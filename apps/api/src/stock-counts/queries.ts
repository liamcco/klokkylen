import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { auditActorName } from "../auth/audit-actor-name";
import { StockCountError } from "./errors";
import { and, asc, desc, eq, isNotNull, sql, type SQLWrapper } from "drizzle-orm";
import { emptyReports, products, stockCountCorrections, stockCountItems, stockCounts } from "../db/schema";
import { stockAt, unitsArrived } from "../inventory/stock";

export function countChronology(count: Record<"countedAt" | "savedAt" | "id", SQLWrapper>) {
  return [count.countedAt, count.savedAt, count.id];
}

export const latestCountFirst = countChronology(stockCounts).map(desc);

export const expectedStock = stockAt(sql`"products"."id"`, sql`now()`);

export function listStockCounts(db: PostgresJsDatabase) {
  return db.select().from(stockCounts).orderBy(...latestCountFirst);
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
  const priorCount = alias(stockCounts, "prior_count");
  const priorItem = alias(stockCountItems, "prior_item");
  const costItem = alias(stockCountItems, "cost_item");
  const costCount = db.select({ id: costItem.countId }).from(costItem)
    .where(and(eq(costItem.productId, stockCountItems.productId), isNotNull(costItem.openingUnitCostMinor)));
  const earlier = countChronology(priorCount);
  const closing = countChronology(stockCounts);
  const previous = db.select({ countedAt: priorCount.countedAt, quantity: priorItem.quantity })
    .from(priorItem)
    .innerJoin(priorCount, eq(priorItem.countId, priorCount.id))
    .where(and(eq(priorItem.productId, stockCountItems.productId), sql`
      (${sql.join(earlier, sql`, `)}) < (${sql.join(closing, sql`, `)})
    `))
    .orderBy(...earlier.map(desc))
    .limit(1)
    .as("previous");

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
      unitsArrived: unitsArrived(stockCountItems.productId, previous.countedAt, stockCounts.countedAt),
    },
    previous: { countedAt: previous.countedAt, quantity: previous.quantity },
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
    .leftJoinLateral(previous, sql`true`)
    .leftJoin(emptyReports, eq(emptyReports.countId, stockCounts.id))
    .leftJoin(stockCountCorrections, and(
      eq(stockCountCorrections.countId, stockCountItems.countId),
      eq(stockCountCorrections.productId, stockCountItems.productId),
    ))
    .where(eq(stockCounts.id, id))
    .orderBy(asc(sql`lower(${products.name})`), asc(products.id), desc(stockCountCorrections.revision));

  const first = rows[0];
  if (!first) throw new StockCountError("NOT_FOUND", "Stock count not found.");

  type Row = (typeof rows)[number];
  const items = new Map<string, Omit<Row["item"], "unitsArrived"> & {
    previousCountedAt: Date | null;
    expectedQuantity: number | null;
    inferredSales: number;
    stockAdjustment: number;
    corrections: NonNullable<Row["correction"]>[];
  }>();
  for (const { item, previous, correction } of rows) {
    const { unitsArrived: units, ...observation } = item;
    const expectedQuantity = previous || units > 0 ? (previous?.quantity ?? 0) + units : null;
    const difference = expectedQuantity === null ? 0 : item.quantity - expectedQuantity;
    const detail = items.get(item.productId) ?? {
      ...observation,
      previousCountedAt: previous?.countedAt ?? null,
      expectedQuantity,
      inferredSales: Math.max(0, -difference),
      stockAdjustment: Math.max(0, difference),
      corrections: [],
    };
    if (correction) detail.corrections.push(correction);
    items.set(item.productId, detail);
  }
  return { ...first.count, savedBy: first.savedBy, report: first.report, items: [...items.values()] };
}
