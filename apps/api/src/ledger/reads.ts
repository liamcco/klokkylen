import { and, asc, desc, eq, inArray, lte, sql, type SQLWrapper } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { InventoryTransaction } from "../inventory/transaction";
import { liquorBottles, productBalances, products, recordLines, records, stockMovements } from "../db/schema";
import { emptyRunning, type Running } from "./running";

/** Reads work on their own or inside the inventory transaction of a command. */
export type LedgerReader = PostgresJsDatabase | InventoryTransaction;

const movementFields = {
  recordId: stockMovements.recordId,
  recordLineId: stockMovements.recordLineId,
  productId: stockMovements.productId,
  effectiveAt: stockMovements.effectiveAt,
  recordedAt: stockMovements.recordedAt,
  quantity: stockMovements.quantity,
  unitCostMinor: stockMovements.unitCostMinor,
  balanceAfter: stockMovements.balanceAfter,
  averageCostAfterMinor: stockMovements.averageCostAfterMinor,
  bottleId: stockMovements.bottleId,
  bottleRemainingAfterMl: stockMovements.bottleRemainingAfterMl,
};

export type LedgerMovement = {
  recordId: string;
  recordLineId: string;
  productId: string;
  effectiveAt: Date;
  recordedAt: Date;
  quantity: number;
  unitCostMinor: number;
  balanceAfter: number;
  averageCostAfterMinor: number;
  /** The liquor bottle moved, in ml, and the ml it has left after the movement. */
  bottleId: string | null;
  bottleRemainingAfterMl: number | null;
};

/** Ledger order: effective time, precedence (a count overrides arrivals), recorded time, record ID, then line. */
export const ledgerOrder = [
  stockMovements.effectiveAt, stockMovements.precedence, stockMovements.recordedAt,
  stockMovements.recordId, stockMovements.sequence,
];

/** The cached current balance of a product, for composing into product queries. */
export function currentBalance(productId: SQLWrapper) {
  return sql<number>`coalesce((
    select ${productBalances.quantity} from ${productBalances} where ${productBalances.productId} = ${productId}
  ), 0)`;
}

export async function currentBalances(db: LedgerReader, productIds: string[]) {
  const rows = productIds.length
    ? await db.select().from(productBalances).where(inArray(productBalances.productId, productIds))
    : [];
  return new Map(productIds.map((id): [string, Running] => {
    const row = rows.find(({ productId }) => productId === id);
    return [id, row ? { balance: row.quantity, averageCostMinor: row.averageCostMinor, averageCostKnown: row.averageCostKnown } : emptyRunning];
  }));
}

/**
 * A product's last movement at or before a time, for a lateral join in reads that cover many products: its
 * `balance_after` and `average_cost_after_minor`, or no row while the product has no history at that time.
 */
export function lastMovementAsOf(productId: SQLWrapper, at: SQLWrapper) {
  return sql`
    select last_movement.balance_after, last_movement.average_cost_after_minor, last_movement.average_cost_known_after
    from ${stockMovements} last_movement
    where last_movement.product_id = ${productId} and last_movement.effective_at <= ${at}
    order by last_movement.effective_at desc, last_movement.precedence desc, last_movement.recorded_at desc,
      last_movement.record_id desc, last_movement.sequence desc
    limit 1
  `;
}

/** A product's balance and average cost after its last movement at or before the given time. */
export async function balanceAt(db: LedgerReader, productId: string, at: Date): Promise<Running> {
  const [last] = await db.select({
    balance: stockMovements.balanceAfter, averageCostMinor: stockMovements.averageCostAfterMinor,
    averageCostKnown: stockMovements.averageCostKnownAfter,
  }).from(stockMovements)
    .where(and(eq(stockMovements.productId, productId), lte(stockMovements.effectiveAt, at)))
    .orderBy(...ledgerOrder.map((column) => desc(column)))
    .limit(1);
  return last ?? emptyRunning;
}

/** A liquor bottle's remaining ml after its last movement at or before the given time. */
export async function bottleRemainingAt(db: LedgerReader, bottleId: string, at: Date): Promise<number> {
  const [last] = await db.select({ remainingMl: stockMovements.bottleRemainingAfterMl }).from(stockMovements)
    .where(and(eq(stockMovements.bottleId, bottleId), lte(stockMovements.effectiveAt, at)))
    .orderBy(...ledgerOrder.map((column) => desc(column)))
    .limit(1);
  return last?.remainingMl ?? 0;
}

/** Bottles on hand at a record's time. Count review also exposes negative fills so they can be reconciled. */
export function bottlesAt(db: LedgerReader, at: Date | null, view: "blind-count" | "count-review" | "write-off" = "count-review") {
  const time = at ? sql`least(${at.toISOString()}::timestamptz, statement_timestamp())` : sql`statement_timestamp()`;
  return db.select({
    bottleId: liquorBottles.id,
    productId: liquorBottles.productId,
    productName: products.name,
    volumeMl: liquorBottles.volumeMl,
    arrivedAt: records.effectiveAt,
    remainingMl: sql<number>`expected.bottle_remaining_after_ml`,
  }).from(liquorBottles)
    .innerJoin(products, eq(products.id, liquorBottles.productId))
    .innerJoin(recordLines, eq(recordLines.id, liquorBottles.recordLineId))
    .innerJoin(records, eq(records.id, recordLines.recordId))
    .crossJoinLateral(sql`(
      select movement.bottle_remaining_after_ml
      from ${stockMovements} movement
      where movement.bottle_id = ${liquorBottles.id}
        and movement.effective_at <= ${time}
      order by movement.effective_at desc, movement.precedence desc, movement.recorded_at desc,
        movement.record_id desc, movement.sequence desc
      limit 1
    ) expected`)
    .where(view === "count-review"
      ? sql`expected.bottle_remaining_after_ml <> 0`
      : sql`expected.bottle_remaining_after_ml > 0`)
    .orderBy(asc(sql`lower(${products.name})`), asc(records.effectiveAt), asc(liquorBottles.id));
}

/** A liquor product's bottles with their cost, volume, cached remaining ml and opened time, oldest Inköp line first. */
export function productBottles(db: LedgerReader, productId: string) {
  return db.select({
    id: liquorBottles.id,
    recordLineId: liquorBottles.recordLineId,
    costMinor: liquorBottles.costMinor,
    volumeMl: liquorBottles.volumeMl,
    remainingMl: liquorBottles.remainingMl,
    openedAt: liquorBottles.openedAt,
  }).from(liquorBottles).where(eq(liquorBottles.productId, productId)).orderBy(asc(liquorBottles.recordLineId), asc(liquorBottles.id));
}

/** A product's movements in ledger order. */
export function productMovements(db: LedgerReader, productId: string): Promise<LedgerMovement[]> {
  return db.select(movementFields).from(stockMovements)
    .where(eq(stockMovements.productId, productId))
    .orderBy(...ledgerOrder.map((column) => asc(column)));
}

export function recordMovements(db: LedgerReader, recordId: string): Promise<LedgerMovement[]> {
  return db.select(movementFields).from(stockMovements)
    .where(eq(stockMovements.recordId, recordId))
    .orderBy(asc(stockMovements.sequence));
}
