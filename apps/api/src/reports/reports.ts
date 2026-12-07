import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { visibleFridgeDrink } from "../catalogue/queries";
import { emptyReports, products } from "../db/schema";
import { RequestError } from "../http-input";
import { expectedStock } from "../stock-counts/queries";

export const pendingReport = isNull(emptyReports.countId);

export const hasPendingReport = sql<boolean>`exists (select 1 from ${emptyReports}
  where ${emptyReports.productId} = ${products.id} and ${pendingReport})`;

export async function addEmptyReport(db: PostgresJsDatabase, productId: string, reporterId: string) {
  const [drink] = await db.select({ quantity: expectedStock }).from(products)
    .where(and(eq(products.id, productId), visibleFridgeDrink));
  if (!drink) throw new RequestError("Drycken finns inte i kylen.", 404);
  if (drink.quantity <= 0) throw new RequestError("Drycken är redan slut.", 409);

  const [report] = await db.insert(emptyReports).values({ productId, reporterId })
    .onConflictDoNothing().returning({ id: emptyReports.id });
  if (!report) throw new RequestError("Drycken har redan rapporterats som slut.", 409);
  return report;
}

export function pendingReportStock(db: PostgresJsDatabase, productIds: string[]) {
  return db.select({ id: products.id, quantity: expectedStock }).from(products)
    .where(and(inArray(products.id, productIds), hasPendingReport));
}

export async function clearPendingReports(db: PostgresJsDatabase, productIds: string[], countedAt?: Date) {
  if (!productIds.length) return;
  await db.delete(emptyReports).where(and(
    inArray(emptyReports.productId, productIds),
    pendingReport,
    countedAt && lt(emptyReports.reportedAt, countedAt),
  ));
}
