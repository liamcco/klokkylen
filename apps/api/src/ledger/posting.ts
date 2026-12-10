import { and, inArray, sql } from "drizzle-orm";
import { maxEffectiveLeadMs } from "@klokkylen/contracts/ledger";
import { productBalances, recordLines, records, stockMovements } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";
import { LedgerError } from "./errors";
import { applyMovement, emptyRunning, type Running } from "./running";

export type LineToPost = {
  productId: string;
  /** Units received. */
  quantity: number;
  /** Cost per unit, excluding pant. */
  unitCostMinor: number;
  note: string | null;
};

export type RecordToPost = {
  kind: "stock-purchase";
  /** When the record happened. A lead of up to five minutes over the database clock is clamped to the recorded time. */
  effectiveAt: Date;
  note: string | null;
  accountId: string | null;
  supplierId?: string | null;
  lines: LineToPost[];
};

export type PostedRecord = {
  id: string;
  effectiveAt: Date;
  recordedAt: Date;
  /** Record line IDs in the order of the posted lines. */
  lineIds: string[];
};

/**
 * The recorded time: PostgreSQL's clock, read after the inventory lock and kept to milliseconds. It stays later than
 * every earlier record, so records with the same effective time post in the order they were saved.
 */
async function recordedTime(tx: InventoryTransaction) {
  const [clock] = await tx.execute<{ ms: number }>(sql`
    select extract(epoch from greatest(
      date_trunc('milliseconds', clock_timestamp()),
      (select max(${records.recordedAt}) + interval '1 millisecond' from ${records})
    )) * 1000 as ms
  `);
  if (!clock) throw new Error("PostgreSQL returned no clock time.");
  return new Date(Number(clock.ms));
}

async function rejectBackdating(tx: InventoryTransaction, productIds: string[], effectiveAt: Date, precedence: number) {
  // Re-posting the movements after an earlier record is not available yet.
  const [later] = await tx.select({ id: stockMovements.id }).from(stockMovements).where(and(
    inArray(stockMovements.productId, productIds),
    sql`(${stockMovements.effectiveAt}, ${stockMovements.precedence}) > (${effectiveAt.toISOString()}::timestamptz, ${precedence})`,
  )).limit(1);
  if (later) throw new LedgerError("BACKDATED_RECORD", "A drink on this record already has stock recorded after its effective time.");
}

async function cachedRunning(tx: InventoryTransaction, productIds: string[]) {
  const rows = await tx.select().from(productBalances).where(inArray(productBalances.productId, productIds));
  return new Map<string, Running>(rows.map(({ productId, quantity, averageCostMinor }) =>
    [productId, { balance: quantity, averageCostMinor }]));
}

/**
 * Saves a record and posts its stock movements, updating each drink's cached balance in the same transaction.
 * Call it inside the inventory transaction, which takes the inventory lock before anything is read.
 */
export async function post(tx: InventoryTransaction, record: RecordToPost): Promise<PostedRecord> {
  const recordedAt = await recordedTime(tx);
  if (record.effectiveAt.valueOf() > recordedAt.valueOf() + maxEffectiveLeadMs) {
    throw new LedgerError("FUTURE_EFFECTIVE_TIME", "The effective time is more than 5 minutes ahead of the server clock.");
  }
  const effectiveAt = record.effectiveAt > recordedAt ? recordedAt : record.effectiveAt;
  const precedence = 0;
  const productIds = [...new Set(record.lines.map(({ productId }) => productId))];
  await rejectBackdating(tx, productIds, effectiveAt, precedence);

  const [saved] = await tx.insert(records).values({
    kind: record.kind, effectiveAt, recordedAt, note: record.note, accountId: record.accountId, supplierId: record.supplierId,
  }).returning({ id: records.id });
  if (!saved) throw new Error("The record insert returned no row.");
  const lines = await tx.insert(recordLines).values(record.lines.map((line, position) => ({
    ...line, recordId: saved.id, position,
  }))).returning({ id: recordLines.id, position: recordLines.position });
  const lineIds = lines.sort((a, b) => a.position - b.position).map(({ id }) => id);

  const running = await cachedRunning(tx, productIds);
  const movements = record.lines.map(({ productId, quantity, unitCostMinor }, sequence) => {
    const after = applyMovement(running.get(productId) ?? emptyRunning, quantity, unitCostMinor);
    running.set(productId, after);
    return {
      recordId: saved.id, recordLineId: lineIds[sequence]!, productId, effectiveAt, precedence, recordedAt, sequence,
      quantity, unitCostMinor, balanceAfter: after.balance, averageCostAfterMinor: after.averageCostMinor,
    };
  });
  await tx.insert(stockMovements).values(movements);
  await tx.insert(productBalances)
    .values([...running].map(([productId, { balance, averageCostMinor }]) => ({ productId, quantity: balance, averageCostMinor })))
    .onConflictDoUpdate({
      target: productBalances.productId,
      set: { quantity: sql`excluded.quantity`, averageCostMinor: sql`excluded.average_cost_minor` },
    });
  return { id: saved.id, effectiveAt, recordedAt, lineIds };
}
