import { and, asc, desc, eq, inArray, lte, sql, type SQLWrapper } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { InventoryTransaction } from "../inventory/transaction";
import { productBalances, stockMovements } from "../db/schema";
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
    return [id, row ? { balance: row.quantity, averageCostMinor: row.averageCostMinor } : emptyRunning];
  }));
}

/** A product's balance and average cost after its last movement at or before the given time. */
export async function balanceAt(db: LedgerReader, productId: string, at: Date): Promise<Running> {
  const [last] = await db.select({
    balance: stockMovements.balanceAfter, averageCostMinor: stockMovements.averageCostAfterMinor,
  }).from(stockMovements)
    .where(and(eq(stockMovements.productId, productId), lte(stockMovements.effectiveAt, at)))
    .orderBy(...ledgerOrder.map((column) => desc(column)))
    .limit(1);
  return last ?? emptyRunning;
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
