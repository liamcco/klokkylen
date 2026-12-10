import { and, asc, desc, eq, sql } from "drizzle-orm";
import { productBalances, recordLines, records, stockMovements } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";
import { bottlesBefore, cacheBottleRemaining, refreshOpenedBottles } from "./bottles";
import { ledgerOrder } from "./reads";
import { isPostingKind, postingRules, type PostingKind, type StatedLine } from "./rules";
import { applyMovement, emptyRunning, liquorRunning, type BottleRunning, type Running } from "./running";

/** Where a record's movements sit in a product's ledger order. */
export type LedgerPosition = { effectiveAt: Date; precedence: number; recordedAt: Date; recordId: string };

/** A movement of the record being posted, not yet in the ledger. A liquor movement names its bottle. */
export type NewMovement = {
  kind: PostingKind;
  line: StatedLine;
  recordLineId: string;
  bottleId: string | null;
  sequence: number;
};

type Posted = {
  quantity: number; unitCostMinor: number; balanceAfter: number; averageCostAfterMinor: number; averageCostKnownAfter: boolean; bottleRemainingAfterMl: number | null;
};

/** The product's running balance and, for liquor, each bottle's remaining ml, as the walk reaches a movement. */
type ProductState = { running: Running; bottles: Map<string, BottleRunning> };

/** Movements of the product before (`<`) or after (`>`) the position, by effective time, precedence, recorded time and record. */
function relativeTo(position: LedgerPosition, comparison: "<" | ">") {
  return sql`(${stockMovements.effectiveAt}, ${stockMovements.precedence}, ${stockMovements.recordedAt}, ${stockMovements.recordId})
    ${sql.raw(comparison)} (${position.effectiveAt.toISOString()}::timestamptz, ${position.precedence}::smallint,
      ${position.recordedAt.toISOString()}::timestamptz, ${position.recordId}::uuid)`;
}

async function stateBefore(tx: InventoryTransaction, productId: string, position: LedgerPosition): Promise<ProductState> {
  const [last] = await tx.select({
    balance: stockMovements.balanceAfter, averageCostMinor: stockMovements.averageCostAfterMinor, averageCostKnown: stockMovements.averageCostKnownAfter,
  }).from(stockMovements)
    .where(and(eq(stockMovements.productId, productId), relativeTo(position, "<")))
    .orderBy(...ledgerOrder.map((column) => desc(column)))
    .limit(1);
  return { running: last ?? emptyRunning, bottles: await bottlesBefore(tx, productId, relativeTo(position, "<")) };
}

function movementsAfter(tx: InventoryTransaction, productId: string, position: LedgerPosition) {
  return tx.select({
    id: stockMovements.id,
    kind: records.kind,
    statedQuantity: recordLines.quantity,
    statedUnitCostMinor: recordLines.unitCostMinor,
    bottleId: stockMovements.bottleId,
    quantity: stockMovements.quantity,
    unitCostMinor: stockMovements.unitCostMinor,
    balanceAfter: stockMovements.balanceAfter,
    averageCostAfterMinor: stockMovements.averageCostAfterMinor,
    averageCostKnownAfter: stockMovements.averageCostKnownAfter,
    bottleRemainingAfterMl: stockMovements.bottleRemainingAfterMl,
  }).from(stockMovements)
    .innerJoin(recordLines, eq(recordLines.id, stockMovements.recordLineId))
    .innerJoin(records, eq(records.id, stockMovements.recordId))
    .where(and(eq(stockMovements.productId, productId), relativeTo(position, ">")))
    .orderBy(...ledgerOrder.map((column) => asc(column)));
}

/** Moves the product state on by a line's movement, derived with its kind's rule, and returns what it posts. */
function derive(kind: PostingKind, line: StatedLine, state: ProductState, bottleId: string | null): Posted {
  const bottle = bottleId === null ? null : state.bottles.get(bottleId);
  if (bottle === undefined) throw new Error(`Bottle ${bottleId} does not belong to the movement's product.`);
  const { quantity, unitCostMinor, costKnown = true } = postingRules[kind].movement(line, state.running, bottle && { ...bottle });
  if (bottle) bottle.remainingMl += quantity;
  state.running = bottle ? liquorRunning(state.bottles.values()) : applyMovement(state.running, quantity, unitCostMinor, costKnown);
  return {
    quantity, unitCostMinor, balanceAfter: state.running.balance, averageCostAfterMinor: state.running.averageCostMinor,
    averageCostKnownAfter: state.running.averageCostKnown,
    bottleRemainingAfterMl: bottle?.remainingMl ?? null,
  };
}

function samePosted(a: Posted, b: Posted) {
  return a.quantity === b.quantity && a.unitCostMinor === b.unitCostMinor && a.balanceAfter === b.balanceAfter &&
    a.averageCostAfterMinor === b.averageCostAfterMinor && a.averageCostKnownAfter === b.averageCostKnownAfter && a.bottleRemainingAfterMl === b.bottleRemainingAfterMl;
}

/**
 * Posts a product's movements for a record at the given position and re-posts the product's later movements in
 * ledger order, recalculating each one from the state before it with its kind's rule. Inserting nothing re-posts
 * after a voided record whose movements were removed; `removedBottles` names the liquor bottles they moved.
 *
 * Re-posting stops at the first later movement that comes out exactly as stored once every bottle the change
 * touched is back at its stored remaining ml: everything after it depends only on that state and on its own line,
 * so it is already right. A movement that restores a stated quantity, such as a Stock count or Töm, is where this
 * normally happens.
 */
export async function repost(
  tx: InventoryTransaction, productId: string, position: LedgerPosition, inserted: NewMovement[], removedBottles: string[] = [],
) {
  const state = await stateBefore(tx, productId, position);
  // Bottles whose remaining ml may differ from what the stored movements say, and bottles whose cache may change.
  const diverged = new Set(removedBottles);
  const touched = new Set(removedBottles);
  const insert = inserted.map(({ kind, line, recordLineId, bottleId, sequence }) => {
    if (bottleId) {
      diverged.add(bottleId);
      touched.add(bottleId);
    }
    return {
      recordId: position.recordId, recordLineId, productId, bottleId, effectiveAt: position.effectiveAt, precedence: position.precedence,
      recordedAt: position.recordedAt, sequence, ...derive(kind, line, state, bottleId),
    };
  });
  if (insert.length) await tx.insert(stockMovements).values(insert);

  const updates: (Posted & { id: string })[] = [];
  let converged = false;
  for (const stored of await movementsAfter(tx, productId, position)) {
    if (!isPostingKind(stored.kind)) throw new Error(`Movements of ${stored.kind} records have no posting rule.`);
    const line = { quantity: stored.statedQuantity, unitCostMinor: stored.statedUnitCostMinor };
    const posted = derive(stored.kind, line, state, stored.bottleId);
    if (stored.bottleId) {
      if (posted.bottleRemainingAfterMl === stored.bottleRemainingAfterMl) diverged.delete(stored.bottleId);
      else diverged.add(stored.bottleId);
    }
    if (samePosted(posted, stored) && !diverged.size) {
      converged = true;
      break;
    }
    if (stored.bottleId) touched.add(stored.bottleId);
    updates.push({ id: stored.id, ...posted });
  }
  if (updates.length) {
    const values = sql.join(updates.map(({ id, quantity, unitCostMinor, balanceAfter, averageCostAfterMinor, averageCostKnownAfter, bottleRemainingAfterMl }) =>
      sql`(${id}::uuid, ${quantity}::integer, ${unitCostMinor}::numeric, ${balanceAfter}::integer, ${averageCostAfterMinor}::numeric,
        ${averageCostKnownAfter}::boolean, ${bottleRemainingAfterMl}::integer)`), sql`, `);
    await tx.execute(sql`
      update ${stockMovements} set
        quantity = reposted.quantity,
        unit_cost_minor = reposted.unit_cost_minor,
        balance_after = reposted.balance_after,
        average_cost_after_minor = reposted.average_cost_after_minor,
        average_cost_known_after = reposted.average_cost_known_after,
        bottle_remaining_after_ml = reposted.bottle_remaining_after_ml
      from (values ${values}) as reposted (id, quantity, unit_cost_minor, balance_after, average_cost_after_minor, average_cost_known_after, bottle_remaining_after_ml)
      where ${stockMovements.id} = reposted.id
    `);
  }
  if (!converged) {
    await tx.insert(productBalances)
      .values({ productId, quantity: state.running.balance, averageCostMinor: state.running.averageCostMinor,
        averageCostKnown: state.running.averageCostKnown })
      .onConflictDoUpdate({
        target: productBalances.productId,
        set: { quantity: sql`excluded.quantity`, averageCostMinor: sql`excluded.average_cost_minor`, averageCostKnown: sql`excluded.average_cost_known` },
      });
    await cacheBottleRemaining(tx, new Map([...touched].map((id) => [id, state.bottles.get(id)?.remainingMl ?? 0])));
  }
  await refreshOpenedBottles(tx, [...touched]);
}
