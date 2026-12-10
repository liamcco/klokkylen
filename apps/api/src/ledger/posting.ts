import { eq, sql } from "drizzle-orm";
import type { WasteReason } from "@klokkylen/contracts/write-offs";
import { maxEffectiveLeadMs, needsBackdatingReason, type RecordKind } from "@klokkylen/contracts/ledger";
import { accounts, recordLines, records, stockMovements } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";
import { createBottles, refreshOpenedBottles } from "./bottles";
import { LedgerError } from "./errors";
import { repost, type LedgerPosition, type NewMovement } from "./repost";
import { isPostingKind, postingRules, type PostingKind } from "./rules";

/** Bottles brought by an Inköp, or one found during a Stock count with its counted fill. */
export type ArrivingBottles = { volumeMl: number; costMinor: number } & (
  { count: number; countedMl?: never } | { count: 1; countedMl: number }
);

export type LineToPost = { productId: string; note: string | null } & (
  | {
    /** The quantity the line states in the product's stock unit: units, or ml for liquor. */
    quantity: number;
    /**
     * Cost per unit, or per ml for liquor, excluding pant. Null where the kind's rule derives the cost, as waste does;
     * for a Stock count, the cost a surplus falls back to (see `StatedLine`).
     */
    unitCostMinor: number | null;
    /** The liquor bottle the line acts on, such as the bottle Öppna or Töm is for. */
    bottleId?: string;
  }
  | { bottles: ArrivingBottles }
);

/** Kinds that save through `post`. Öppna (bottle-opening) posts no movements; it marks its bottle opened. */
export type KindToPost = PostingKind | "bottle-opening";

export type RecordToPost = {
  kind: KindToPost;
  /**
   * When the record happened, or null for the time it is recorded. A lead of up to five minutes over the database
   * clock is clamped to the recorded time.
   */
  effectiveAt: Date | null;
  /** Required when the effective time is more than 7 days before the recorded time. */
  backdatingReason: string | null;
  note: string | null;
  accountId: string | null;
  supplierId?: string | null;
  /** Required for waste records and only valid on them. */
  wasteReason?: WasteReason | null;
  lines: LineToPost[];
};

export type PostedRecord = {
  id: string;
  effectiveAt: Date;
  recordedAt: Date;
  /** Record line IDs in the order of the posted lines. */
  lineIds: string[];
};

export type VoidedRecordRow = {
  id: string;
  kind: RecordKind;
  effectiveAt: Date;
  recordedAt: Date;
  voidedAt: Date;
  voidedBy: string | null;
  voidReason: string;
};

/** Read the wall clock after acquiring the inventory lock. PostgreSQL's now() is fixed before the lock wait. */
export async function databaseTime(tx: InventoryTransaction) {
  const [clock] = await tx.execute<{ ms: number; sameTick: boolean }>(sql`
    select ms, to_timestamp(ms / 1000) = (select max(recorded_at) from klokkylen.records) as "sameTick"
    from (select extract(epoch from date_trunc('milliseconds', clock_timestamp())) * 1000 as ms) clock
  `);
  if (!clock) throw new Error("PostgreSQL returned no clock time.");
  // Keep sequential saves ordered within the millisecond precision used by the wire and the replay cursor.
  if (clock.sameTick) {
    const [next] = await tx.execute<{ ms: number }>(sql`
      select extract(epoch from date_trunc('milliseconds', clock_timestamp())) * 1000 as ms
      from pg_sleep(0.001)
    `);
    return new Date(Number(next!.ms));
  }
  return new Date(Number(clock.ms));
}

export async function recordTimes(tx: InventoryTransaction, record: Pick<RecordToPost, "effectiveAt" | "backdatingReason">) {
  const recordedAt = await databaseTime(tx);
  const requested = record.effectiveAt ?? recordedAt;
  if (requested.valueOf() > recordedAt.valueOf() + maxEffectiveLeadMs) {
    throw new LedgerError("FUTURE_EFFECTIVE_TIME", "The effective time is more than 5 minutes ahead of the server clock.");
  }
  const effectiveAt = requested > recordedAt ? recordedAt : requested;
  if (needsBackdatingReason(effectiveAt, recordedAt) && !record.backdatingReason?.trim()) {
    throw new LedgerError("REASON_REQUIRED", "Enter a reason for a record dated more than 7 days ago.");
  }
  return { effectiveAt, recordedAt };
}

/** Re-posts each product of the position from there, inserting the given movements of the record first. */
async function repostProducts(
  tx: InventoryTransaction, position: LedgerPosition, productIds: string[],
  inserted: (productId: string) => NewMovement[] = () => [], removedBottles: (productId: string) => string[] = () => [],
) {
  for (const productId of [...new Set(productIds)].sort()) {
    await repost(tx, productId, position, inserted(productId), removedBottles(productId));
  }
}

/** The saved line states the total ml arriving or the counted fill of a found bottle. */
function statedLine(line: LineToPost) {
  if (!("bottles" in line)) return line;
  const { productId, note, bottles: { count, volumeMl, costMinor, countedMl } } = line;
  return { productId, note, quantity: countedMl ?? count * volumeMl, unitCostMinor: costMinor / volumeMl };
}

/**
 * Saves a record and posts its stock movements, updating each drink's cached balance in the same transaction. When
 * the record is earlier than later movements of a drink it touches, those movements are re-posted in order. A line
 * with arriving liquor bottles creates them and posts one movement per bottle.
 * Call it inside the inventory transaction, which takes the inventory lock before anything is read.
 */
export async function post(tx: InventoryTransaction, record: RecordToPost, times?: Awaited<ReturnType<typeof recordTimes>>): Promise<PostedRecord> {
  const { recordedAt, effectiveAt } = times ?? await recordTimes(tx, record);

  const [saved] = await tx.insert(records).values({
    kind: record.kind, effectiveAt, recordedAt, note: record.note, accountId: record.accountId, supplierId: record.supplierId,
    wasteReason: record.wasteReason,
    backdatingReason: needsBackdatingReason(effectiveAt, recordedAt) ? record.backdatingReason : null,
  }).returning({ id: records.id });
  if (!saved) throw new Error("The record insert returned no row.");
  const lines = await tx.insert(recordLines).values(record.lines.map((line, position) => ({
    ...statedLine(line), recordId: saved.id, position,
  }))).returning({ id: recordLines.id, position: recordLines.position });
  const lineIds = lines.sort((a, b) => a.position - b.position).map(({ id }) => id);

  const { kind } = record;
  if (isPostingKind(kind)) {
    const movements: (NewMovement & { productId: string })[] = [];
    for (const [index, line] of record.lines.entries()) {
      const recordLineId = lineIds[index]!;
      const { productId, quantity, unitCostMinor } = statedLine(line);
      const bottleIds = "bottles" in line
        ? await createBottles(tx, { productId, recordLineId, ...line.bottles })
        : [line.bottleId ?? null];
      for (const bottleId of bottleIds) {
        movements.push({ productId, kind, line: { quantity, unitCostMinor }, recordLineId, bottleId, sequence: movements.length });
      }
    }
    const position = { effectiveAt, precedence: postingRules[kind].precedence, recordedAt, recordId: saved.id };
    await repostProducts(tx, position, movements.map(({ productId }) => productId),
      (productId) => movements.filter((movement) => movement.productId === productId));
  }
  if (kind === "bottle-opening") await refreshOpenedBottles(tx, bottlesOf(record.lines));
  return { id: saved.id, effectiveAt, recordedAt, lineIds };
}

function bottlesOf(lines: ({ bottleId?: string | null } | { bottles: ArrivingBottles })[]) {
  return lines.flatMap((line) => "bottleId" in line && line.bottleId ? [line.bottleId] : []);
}

/**
 * Voids a saved record: it keeps its lines and gains who voided it, when and why, while its stock movements are
 * removed and the drinks it touched are re-posted from its effective time. Call it inside the inventory transaction.
 */
export async function voidRecord(tx: InventoryTransaction, { recordId, reason, accountId }: {
  recordId: string; reason: string; accountId: string | null;
}): Promise<VoidedRecordRow | null> {
  const [record] = await tx.select({
    id: records.id, kind: records.kind, status: records.status, effectiveAt: records.effectiveAt, recordedAt: records.recordedAt,
  }).from(records).where(eq(records.id, recordId));
  if (!record) return null;
  if (record.status === "void") throw new LedgerError("RECORD_ALREADY_VOID", "The record is already void.");
  if (!reason.trim()) throw new LedgerError("REASON_REQUIRED", "Enter a reason for voiding the record.");

  const voidedAt = await databaseTime(tx);
  if (isPostingKind(record.kind)) {
    await tx.execute(sql`update klokkylen.records set voided_movements = coalesce((
      select jsonb_agg(jsonb_build_object('productId', m.product_id, 'productName', p.name,
        'bottleId', m.bottle_id, 'quantity', m.quantity, 'balanceBefore', m.balance_after - m.quantity,
        'balanceAfter', m.balance_after) order by m.sequence)
      from klokkylen.stock_movements m join klokkylen.products p on p.id = m.product_id
      where m.record_id = ${record.id}), '[]'::jsonb) where id = ${record.id}`);
    const removed = await tx.delete(stockMovements).where(eq(stockMovements.recordId, record.id))
      .returning({ productId: stockMovements.productId, bottleId: stockMovements.bottleId });
    const position = { ...record, recordId: record.id, precedence: postingRules[record.kind].precedence };
    await repostProducts(tx, position, removed.map(({ productId }) => productId), undefined, (productId) =>
      removed.flatMap((movement) => movement.productId === productId && movement.bottleId ? [movement.bottleId] : []));
  }

  const [voided] = await tx.update(records).set({
    status: "void", voidedAt, voidedBy: accountId, voidReason: reason.trim(),
    voidedByName: accountId === null
      ? null
      : sql`(select ${accounts.displayName} from ${accounts} where ${accounts.id} = ${accountId})`,
  }).where(eq(records.id, record.id)).returning({
    id: records.id, kind: records.kind, effectiveAt: records.effectiveAt, recordedAt: records.recordedAt,
    voidedAt: records.voidedAt, voidedBy: records.voidedByName, voidReason: records.voidReason,
  });
  if (!voided?.voidedAt || voided.voidReason === null) throw new Error("The void update returned no row.");
  if (record.kind === "bottle-opening") {
    await refreshOpenedBottles(tx, bottlesOf(await tx.select({ bottleId: recordLines.bottleId }).from(recordLines)
      .where(eq(recordLines.recordId, record.id))));
  }
  return { ...voided, voidedAt: voided.voidedAt, voidReason: voided.voidReason };
}
