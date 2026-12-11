import { asc, desc, eq, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { ExpectedStock, StockCount, StockCountSummary } from "@klokkylen/contracts/stock-counts";
import { auditActorName } from "../auth/audit-actor-name";
import { emptyReports, liquorBottles, products, recordLines, records, stockCountRecords, stockMovements } from "../db/schema";
import { RequestError } from "../http-input";
import { lastMovementAsOf, recordMovements } from "../ledger";

const summaryFields = {
  id: records.id,
  status: records.status,
  effectiveAt: records.effectiveAt,
  recordedAt: records.recordedAt,
  partial: stockCountRecords.partial,
  fromReport: sql<boolean>`exists (select 1 from ${emptyReports} where ${emptyReports.countId} = ${records.id})`,
};

function serializeSummary({ effectiveAt, recordedAt, ...summary }: {
  id: string; status: StockCountSummary["status"]; effectiveAt: Date; recordedAt: Date; partial: boolean; fromReport: boolean;
}): StockCountSummary {
  return { ...summary, effectiveAt: effectiveAt.toISOString(), recordedAt: recordedAt.toISOString() };
}

export async function listStockCounts(db: PostgresJsDatabase): Promise<StockCountSummary[]> {
  const rows = await db.select(summaryFields).from(records)
    .innerJoin(stockCountRecords, eq(stockCountRecords.recordId, records.id))
    .orderBy(desc(records.effectiveAt), desc(records.recordedAt), desc(records.id));
  return rows.map(serializeSummary);
}

/** Every drink sold by the can or bottle with its expected stock at the time, or now by the database clock. */
export function expectedStock(db: PostgresJsDatabase, at: Date | null): Promise<ExpectedStock[]> {
  const time = at ? sql`least(${at.toISOString()}::timestamptz, statement_timestamp())` : sql`statement_timestamp()`;
  return db.select({
    id: products.id,
    name: products.name,
    active: products.active,
    expectedStock: sql<number | null>`expected.balance_after`,
  }).from(products)
    .leftJoinLateral(sql`(${lastMovementAsOf(products.id, time)}) expected`, sql`true`)
    .where(eq(products.kind, "unit"))
    .orderBy(asc(sql`lower(${products.name})`), asc(products.id));
}

export async function stockCountDetails(db: PostgresJsDatabase, id: string): Promise<StockCount> {
  const [record] = await db.select({
    ...summaryFields,
    note: records.note,
    accountId: records.accountId,
    savedBy: records.actorName,
    backdatingReason: records.backdatingReason,
    voidedAt: records.voidedAt,
    voidedBy: records.voidedByName,
    voidReason: records.voidReason,
  }).from(records)
    .innerJoin(stockCountRecords, eq(stockCountRecords.recordId, records.id))
    .where(eq(records.id, id));
  if (!record) throw new RequestError("Stock count not found.", 404);

  const [report] = await db.select({
    id: emptyReports.id,
    productId: emptyReports.productId,
    reportedAt: emptyReports.reportedAt,
    reportedBy: auditActorName(emptyReports.actorName),
    decision: emptyReports.decision,
    resolvedQuantity: emptyReports.resolvedQuantity,
  }).from(emptyReports).where(eq(emptyReports.countId, id));

  const lines = await db.select({
    productId: recordLines.productId,
    productName: products.name,
    quantity: recordLines.quantity,
    note: recordLines.note,
    fallbackCostMinor: recordLines.unitCostMinor,
    averageCostKnownAfter: stockMovements.averageCostKnownAfter,
    bottleId: liquorBottles.id,
    volumeMl: liquorBottles.volumeMl,
    found: sql<boolean>`coalesce(${liquorBottles.recordLineId} = ${recordLines.id}, false)`,
    bottleRemainingAfterMl: stockMovements.bottleRemainingAfterMl,
    movedQuantity: stockMovements.quantity,
    balanceAfter: stockMovements.balanceAfter,
    unitCostMinor: stockMovements.unitCostMinor,
    openingStock: sql<boolean>`${stockMovements.id} is not null and not exists (
      select 1 from ${stockMovements} earlier
      where earlier.product_id = ${stockMovements.productId}
        and (earlier.effective_at, earlier.precedence, earlier.recorded_at, earlier.record_id, earlier.sequence)
          < (${stockMovements.effectiveAt}, ${stockMovements.precedence}, ${stockMovements.recordedAt},
            ${stockMovements.recordId}, ${stockMovements.sequence})
    )`,
  }).from(recordLines)
    .innerJoin(products, eq(products.id, recordLines.productId))
    .leftJoin(liquorBottles, or(eq(liquorBottles.id, recordLines.bottleId), eq(liquorBottles.recordLineId, recordLines.id)))
    .leftJoin(stockMovements, eq(stockMovements.recordLineId, recordLines.id))
    .where(eq(recordLines.recordId, id))
    .orderBy(asc(sql`lower(${products.name})`), asc(products.id));
  const movements = (await recordMovements(db, id)).map(({ productId, bottleId, quantity, unitCostMinor, balanceAfter, averageCostAfterMinor }) => ({
    productId, bottleId, quantity, unitCostMinor, balanceBefore: balanceAfter - quantity, balanceAfter, averageCostAfterMinor,
  }));

  const { note, accountId, savedBy, backdatingReason, voidedAt, voidedBy, voidReason } = record;
  return {
    ...serializeSummary(record), accountId, savedBy, backdatingReason, voidedAt: voidedAt?.toISOString() ?? null, voidedBy, voidReason,
    note,
    report: report?.decision && report.resolvedQuantity !== null
      ? { ...report, decision: report.decision, resolvedQuantity: report.resolvedQuantity, reportedAt: report.reportedAt.toISOString() }
      : null,
    bottles: lines.flatMap(({ productId, productName, bottleId, volumeMl, quantity, found, bottleRemainingAfterMl, movedQuantity }) =>
      bottleId && volumeMl !== null ? [{
        productId, productName, bottleId, volumeMl, found, remainingMl: quantity,
        expectedMl: bottleRemainingAfterMl !== null && movedQuantity !== null ? bottleRemainingAfterMl - movedQuantity : null,
        differenceMl: movedQuantity,
      }] : []),
    items: lines.filter(({ bottleId }) => bottleId === null).map(({ productId, productName, quantity, note, fallbackCostMinor, averageCostKnownAfter, movedQuantity, balanceAfter, unitCostMinor, openingStock }) => {
      const posted = movedQuantity !== null && balanceAfter !== null;
      return {
        productId, productName, quantity, note, openingStock,
        expectedQuantity: posted ? balanceAfter - movedQuantity : null,
        difference: movedQuantity,
        unitCostMinor,
        ...(record.status === "void" && { fallbackCostMinor }),
        unknownCost: posted && movedQuantity > 0 && averageCostKnownAfter === false,
      };
    }),
    movements,
  };
}
