import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { StockObservation } from "@klokkylen/contracts/stock-counts";
import { products, stockCountCorrections, stockCountItems, stockCounts } from "../db/schema";
import { isOutsideCorrectionWindow } from "@klokkylen/contracts/corrections";
import { withInventoryTransaction, type InventoryTransaction } from "../inventory/transaction";
import { supersedePendingReports } from "../reports/reports";
import { draftUndoDeadline } from "./draft-undo";
import { StockCountError } from "./errors";
import { countChronology } from "../inventory/stock";

export async function insertStockCount(
  db: InventoryTransaction,
  items: (StockObservation & { productId: string })[],
  accountId: string | null,
  countedAt?: Date,
  savedAt?: Date,
) {
  if (!items.length) throw new StockCountError("INVALID_INPUT", "Enter a quantity for at least one drink.");
  const availableProducts = await db.select({ id: products.id }).from(products)
    .where(and(eq(products.kind, "unit"), inArray(products.id, items.map(({ productId }) => productId))))
    .orderBy(asc(products.id)).for("share");
  if (availableProducts.length !== items.length) {
    throw new StockCountError("INVALID_INPUT", "Stock counts only accept registered drinks sold by the can or bottle.");
  }
  // The transaction can already be old by the time it acquires the inventory lock.
  const recordedAt = sql`statement_timestamp()`;
  const [count] = await db.insert(stockCounts).values({
    countedAt: countedAt ?? recordedAt, savedAt: savedAt ?? recordedAt, accountId,
  }).returning();
  if (!count) throw new Error("Stock count insert returned no record.");
  await db.insert(stockCountItems).values(items.map((item) => ({ ...item, countId: count.id })));
  return count;
}

export function saveStockCount(
  db: PostgresJsDatabase,
  items: (StockObservation & { productId: string })[],
  accountId: string | null,
  countedAt?: Date,
) {
  return withInventoryTransaction(db, (tx) => recordStockCount(tx, items, accountId, countedAt));
}

export async function recordStockCount(
  tx: InventoryTransaction, items: (StockObservation & { productId: string })[], accountId: string | null, countedAt?: Date,
) {
  const count = await insertStockCount(tx, items, accountId, countedAt);
  await supersedePendingReports(tx, items.map(({ productId }) => productId), { countId: count.id });
  return count;
}

export async function correctStockCount(db: PostgresJsDatabase, {
  countId, productId, accountId, revision, reason, openingUnitCostMinor: submittedCost, ...observation
}: {
  countId: string;
  productId: string;
  accountId: string | null;
  revision: number;
  reason: string | null;
  openingUnitCostMinor?: number | null;
  quantity: number;
  note?: string | null;
}) {
  await withInventoryTransaction(db, async (tx) => {
    if (submittedCost !== undefined) {
      await tx.select({ id: products.id }).from(products).where(eq(products.id, productId)).for("update");
    }
    const target = and(eq(stockCountItems.countId, countId), eq(stockCountItems.productId, productId));
    const [previous] = await tx.select().from(stockCountItems).where(target).for("update");
    if (!previous) throw new StockCountError("NOT_FOUND", "Counted drink not found.");
    const [count] = await tx.select({ countedAt: stockCounts.countedAt }).from(stockCounts).where(and(eq(stockCounts.id, countId), isNull(stockCounts.withdrawnAt)));
    if (!count) throw new StockCountError("NOT_FOUND", "Stock count not found.");
    if (await draftUndoDeadline(tx, countId)) {
      throw new StockCountError("DRAFT_UNDO_AVAILABLE", "Undo the finish to edit this count.");
    }
    if (isOutsideCorrectionWindow(count.countedAt)) {
      throw new StockCountError("CORRECTION_WINDOW_CLOSED", "Stock counts older than 30 days are read-only.");
    }
    if (previous.revision !== revision) {
      throw new StockCountError("STALE_REVISION", "This count changed. Reload it and try again.");
    }
    const openingUnitCostMinor = submittedCost === undefined ? previous.openingUnitCostMinor : submittedCost;
    if (openingUnitCostMinor !== null && previous.openingUnitCostMinor === null) {
      const [first] = await tx.select({ id: stockCounts.id }).from(stockCounts)
        .innerJoin(stockCountItems, eq(stockCountItems.countId, stockCounts.id))
        .where(and(eq(stockCountItems.productId, productId), isNull(stockCounts.withdrawnAt)))
        .orderBy(...countChronology(stockCounts).map(asc)).limit(1);
      if (first?.id !== countId) throw new StockCountError("INVALID_INPUT", "Record an opening unit cost on the first stock count for this drink.");
      const [existingCost] = await tx.select({ id: stockCountItems.countId }).from(stockCountItems)
        .where(and(eq(stockCountItems.productId, productId), isNotNull(stockCountItems.openingUnitCostMinor)));
      if (existingCost) throw new StockCountError("OPENING_COST_CONFLICT", "This drink already has an opening unit cost on another stock count.");
    }
    const note = observation.note === undefined ? previous.note : observation.note;
    if (observation.quantity === previous.quantity && note === previous.note &&
        openingUnitCostMinor === previous.openingUnitCostMinor) {
      throw new StockCountError("INVALID_INPUT", "Change the quantity, note, or opening unit cost.");
    }
    await tx.insert(stockCountCorrections).values({
      countId,
      productId,
      revision: previous.revision,
      previousQuantity: previous.quantity,
      previousOpeningUnitCostMinor: previous.openingUnitCostMinor,
      previousNote: previous.note,
      reason,
      accountId,
    });
    await tx.update(stockCountItems).set({
      quantity: observation.quantity, note, openingUnitCostMinor, revision: previous.revision + 1,
    }).where(target);
  });
  return { id: countId };
}
