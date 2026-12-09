import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { visibleFridgeDrink } from "../fridge/visibility";
import { emptyReports, products, stockCounts } from "../db/schema";
import { RequestError } from "../http-input";
import { currentStock } from "../inventory/stock";
import { withInventoryTransaction } from "../inventory/transaction";

export const pendingReport = and(isNull(emptyReports.countId), isNull(emptyReports.supersededAt));

export const hasPendingReport = sql<boolean>`exists (select 1 from ${emptyReports}
  where ${emptyReports.productId} = ${products.id} and ${pendingReport})`;

export function addEmptyReport(db: PostgresJsDatabase, productId: string, reporterId: string) {
  return withInventoryTransaction(db, async (tx) => {
    const [drink] = await tx.select({ quantity: currentStock }).from(products)
      .where(and(eq(products.id, productId), visibleFridgeDrink));
    if (!drink) throw new RequestError("Drycken finns inte i kylen.", 404);
    if (drink.quantity <= 0) throw new RequestError("Drycken är redan slut.", 409);

    const [report] = await tx.insert(emptyReports).values({ productId, reporterId })
      .onConflictDoNothing().returning({ id: emptyReports.id });
    if (!report) throw new RequestError("Drycken har redan rapporterats som slut.", 409);
    return report;
  });
}

export function pendingReportStock(db: PostgresJsDatabase, productIds: string[]) {
  return db.select({ id: products.id, quantity: currentStock }).from(products)
    .where(and(inArray(products.id, productIds), hasPendingReport));
}

export async function supersedePendingReports(
  db: PostgresJsDatabase,
  productIds: string[],
  source: { countId: string } | { stockPurchaseId: string },
) {
  if (!productIds.length) return;
  const countTime = "countId" in source
    ? db.select({ countedAt: stockCounts.countedAt }).from(stockCounts).where(eq(stockCounts.id, source.countId))
    : undefined;
  await db.update(emptyReports).set({
    supersededAt: sql`clock_timestamp()`,
    ...("countId" in source
      ? { supersededByCountId: source.countId }
      : { supersededByStockPurchaseId: source.stockPurchaseId }),
  }).where(and(
    inArray(emptyReports.productId, productIds),
    pendingReport,
    countTime && lt(emptyReports.reportedAt, countTime),
  ));
}
