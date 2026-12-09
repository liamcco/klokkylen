import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { auditActorName } from "../auth/audit-actor-name";
import { StockCountError } from "./errors";
import { and, asc, desc, eq, getTableColumns, isNotNull, isNull, sql } from "drizzle-orm";
import { emptyReports, products, stockCountCorrections, stockCountItems, stockCounts } from "../db/schema";
import { countChronology, stockAt, stockCountReconciliation } from "../inventory/stock";

const latestCountFirst = countChronology(stockCounts).map(desc);

export function listStockCounts(db: PostgresJsDatabase) {
  return db.select({
    ...getTableColumns(stockCounts),
    fromReport: sql<boolean>`exists (select 1 from ${emptyReports} where ${emptyReports.countId} = ${stockCounts.id})`,
  }).from(stockCounts).where(isNull(stockCounts.withdrawnAt)).orderBy(...latestCountFirst);
}

export function stockForZeroCheck(db: PostgresJsDatabase, countedAt: Date) {
  return db.select({
    id: products.id,
    name: products.name,
    active: products.active,
    expectedStock: stockAt(sql`"products"."id"`, sql`${countedAt.toISOString()}::timestamptz`, true),
  }).from(products)
    .where(eq(products.kind, "unit"))
    .orderBy(asc(sql`lower(${products.name})`), asc(products.id));
}

export async function stockCountDetails(db: PostgresJsDatabase, id: string) {
  const costItem = alias(stockCountItems, "cost_item");
  const costCount = db.select({ id: costItem.countId }).from(costItem)
    .where(and(eq(costItem.productId, stockCountItems.productId), isNotNull(costItem.openingUnitCostMinor)));
  const reconciliation = stockCountReconciliation(stockCountItems.productId, stockCountItems.quantity, stockCounts);

  const rows = await db.select({
    count: {
      id: stockCounts.id,
      countedAt: stockCounts.countedAt,
      savedAt: stockCounts.savedAt,
      accountId: stockCounts.accountId,
    },
    savedBy: auditActorName(stockCounts.actorName),
    report: {
      id: emptyReports.id,
      reportedAt: emptyReports.reportedAt,
      reportedBy: auditActorName(emptyReports.actorName),
      decision: emptyReports.decision,
      productId: emptyReports.productId,
      resolvedQuantity: emptyReports.resolvedQuantity,
    },
    item: {
      productId: stockCountItems.productId,
      productName: products.name,
      quantity: stockCountItems.quantity,
      openingUnitCostMinor: stockCountItems.openingUnitCostMinor,
      openingCostCountId: sql<string | null>`(${costCount})`,
      note: stockCountItems.note,
      revision: stockCountItems.revision,
      previousCountedAt: sql<Date | null>`reconciliation.previous_counted_at`.mapWith(stockCounts.countedAt),
      expectedQuantity: sql<number | null>`reconciliation.expected_quantity`,
      inferredSales: sql<number>`reconciliation.inferred_sales`,
      stockAdjustment: sql<number>`reconciliation.stock_adjustment`,
    },
    correction: {
      revision: stockCountCorrections.revision,
      previousQuantity: stockCountCorrections.previousQuantity,
      previousOpeningUnitCostMinor: stockCountCorrections.previousOpeningUnitCostMinor,
      previousNote: stockCountCorrections.previousNote,
      reason: stockCountCorrections.reason,
      correctedBy: auditActorName(stockCountCorrections.actorName, stockCountCorrections.correctedBy),
      correctedAt: stockCountCorrections.correctedAt,
    },
  }).from(stockCounts)
    .innerJoin(stockCountItems, eq(stockCountItems.countId, stockCounts.id))
    .innerJoin(products, eq(products.id, stockCountItems.productId))
    .crossJoinLateral(sql`(${reconciliation}) reconciliation`)
    .leftJoin(emptyReports, eq(emptyReports.countId, stockCounts.id))
    .leftJoin(stockCountCorrections, and(
      eq(stockCountCorrections.countId, stockCountItems.countId),
      eq(stockCountCorrections.productId, stockCountItems.productId),
    ))
    .where(and(eq(stockCounts.id, id), isNull(stockCounts.withdrawnAt)))
    .orderBy(asc(sql`lower(${products.name})`), asc(products.id), desc(stockCountCorrections.revision));

  const first = rows[0];
  if (!first) throw new StockCountError("NOT_FOUND", "Stock count not found.");

  type Row = (typeof rows)[number];
  const items = new Map<string, Row["item"] & { corrections: NonNullable<Row["correction"]>[] }>();
  for (const { item, correction } of rows) {
    const detail = items.get(item.productId) ?? { ...item, corrections: [] };
    if (correction) detail.corrections.push(correction);
    items.set(item.productId, detail);
  }
  return { ...first.count, savedBy: first.savedBy, report: first.report, items: [...items.values()] };
}
