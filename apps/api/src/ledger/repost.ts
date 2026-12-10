import { and, asc, desc, eq, sql } from "drizzle-orm";
import { productBalances, recordLines, records, stockMovements } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";
import { ledgerOrder } from "./reads";
import { isPostingKind, postingRules, type PostingKind, type StatedLine } from "./rules";
import { applyMovement, emptyRunning, type Running } from "./running";

/** Where a record's movements sit in a product's ledger order. */
export type LedgerPosition = { effectiveAt: Date; precedence: number; recordedAt: Date; recordId: string };

/** A movement of the record being posted, not yet in the ledger. */
export type NewMovement = {
  kind: PostingKind;
  line: StatedLine;
  recordLineId: string;
  sequence: number;
};

type Posted = { quantity: number; unitCostMinor: number; balanceAfter: number; averageCostAfterMinor: number };

/** Movements of the product before (`<`) or after (`>`) the position, by effective time, precedence, recorded time and record. */
function relativeTo(position: LedgerPosition, comparison: "<" | ">") {
  return sql`(${stockMovements.effectiveAt}, ${stockMovements.precedence}, ${stockMovements.recordedAt}, ${stockMovements.recordId})
    ${sql.raw(comparison)} (${position.effectiveAt.toISOString()}::timestamptz, ${position.precedence}::smallint,
      ${position.recordedAt.toISOString()}::timestamptz, ${position.recordId}::uuid)`;
}

async function runningBefore(tx: InventoryTransaction, productId: string, position: LedgerPosition): Promise<Running> {
  const [last] = await tx.select({
    balance: stockMovements.balanceAfter, averageCostMinor: stockMovements.averageCostAfterMinor,
  }).from(stockMovements)
    .where(and(eq(stockMovements.productId, productId), relativeTo(position, "<")))
    .orderBy(...ledgerOrder.map((column) => desc(column)))
    .limit(1);
  return last ?? emptyRunning;
}

function movementsAfter(tx: InventoryTransaction, productId: string, position: LedgerPosition) {
  return tx.select({
    id: stockMovements.id,
    kind: records.kind,
    statedQuantity: recordLines.quantity,
    statedUnitCostMinor: recordLines.unitCostMinor,
    quantity: stockMovements.quantity,
    unitCostMinor: stockMovements.unitCostMinor,
    balanceAfter: stockMovements.balanceAfter,
    averageCostAfterMinor: stockMovements.averageCostAfterMinor,
  }).from(stockMovements)
    .innerJoin(recordLines, eq(recordLines.id, stockMovements.recordLineId))
    .innerJoin(records, eq(records.id, stockMovements.recordId))
    .where(and(eq(stockMovements.productId, productId), relativeTo(position, ">")))
    .orderBy(...ledgerOrder.map((column) => asc(column)));
}

function derive(kind: PostingKind, line: StatedLine, running: Running): { posted: Posted; after: Running } {
  const { quantity, unitCostMinor } = postingRules[kind].movement(line, running);
  const after = applyMovement(running, quantity, unitCostMinor);
  return {
    posted: { quantity, unitCostMinor, balanceAfter: after.balance, averageCostAfterMinor: after.averageCostMinor },
    after,
  };
}

function samePosted(a: Posted, b: Posted) {
  return a.quantity === b.quantity && a.unitCostMinor === b.unitCostMinor &&
    a.balanceAfter === b.balanceAfter && a.averageCostAfterMinor === b.averageCostAfterMinor;
}

/**
 * Posts a product's movements for a record at the given position and re-posts the product's later movements in
 * ledger order, recalculating each one from the running balance before it with its kind's rule. Inserting nothing
 * re-posts after a voided record whose movements were removed.
 *
 * Re-posting stops at the first later movement that comes out exactly as stored: everything after it depends only
 * on the running balance it leaves and on its own line, so it is already right. A movement that restores a stated
 * quantity, such as a Stock count, is where this normally happens.
 */
export async function repost(
  tx: InventoryTransaction, productId: string, position: LedgerPosition, inserted: NewMovement[],
) {
  let running = await runningBefore(tx, productId, position);
  const insert = inserted.map(({ kind, line, recordLineId, sequence }) => {
    const { posted, after } = derive(kind, line, running);
    running = after;
    return {
      recordId: position.recordId, recordLineId, productId, effectiveAt: position.effectiveAt, precedence: position.precedence,
      recordedAt: position.recordedAt, sequence, ...posted,
    };
  });
  if (insert.length) await tx.insert(stockMovements).values(insert);

  const updates: (Posted & { id: string })[] = [];
  let converged = false;
  for (const stored of await movementsAfter(tx, productId, position)) {
    if (!isPostingKind(stored.kind)) throw new Error(`Movements of ${stored.kind} records have no posting rule.`);
    const { posted, after } = derive(stored.kind, { quantity: stored.statedQuantity, unitCostMinor: stored.statedUnitCostMinor }, running);
    running = after;
    if (samePosted(posted, stored)) {
      converged = true;
      break;
    }
    updates.push({ id: stored.id, ...posted });
  }
  if (updates.length) {
    const values = sql.join(updates.map(({ id, quantity, unitCostMinor, balanceAfter, averageCostAfterMinor }) =>
      sql`(${id}::uuid, ${quantity}::integer, ${unitCostMinor}::numeric, ${balanceAfter}::integer, ${averageCostAfterMinor}::numeric)`), sql`, `);
    await tx.execute(sql`
      update ${stockMovements} set
        quantity = reposted.quantity,
        unit_cost_minor = reposted.unit_cost_minor,
        balance_after = reposted.balance_after,
        average_cost_after_minor = reposted.average_cost_after_minor
      from (values ${values}) as reposted (id, quantity, unit_cost_minor, balance_after, average_cost_after_minor)
      where ${stockMovements.id} = reposted.id
    `);
  }
  if (!converged) {
    await tx.insert(productBalances)
      .values({ productId, quantity: running.balance, averageCostMinor: running.averageCostMinor })
      .onConflictDoUpdate({
        target: productBalances.productId,
        set: { quantity: sql`excluded.quantity`, averageCostMinor: sql`excluded.average_cost_minor` },
      });
  }
}
