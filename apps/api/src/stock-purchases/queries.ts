import { and, asc, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { StockPurchase, StockPurchaseSummary } from "@klokkylen/contracts/stock-purchases";
import { purchaseReceiptLines, purchaseReceipts, recordLines, records } from "../db/schema";
import { RequestError } from "../http-input";
import { recordMovements } from "../ledger";

const summaryFields = {
  id: records.id, status: records.status, effectiveAt: records.effectiveAt, recordedAt: records.recordedAt,
};

function serializeSummary({ id, status, effectiveAt, recordedAt }: {
  id: string; status: StockPurchaseSummary["status"]; effectiveAt: Date; recordedAt: Date;
}): StockPurchaseSummary {
  return { id, status, effectiveAt: effectiveAt.toISOString(), recordedAt: recordedAt.toISOString() };
}

export async function listStockPurchases(db: PostgresJsDatabase): Promise<StockPurchaseSummary[]> {
  const rows = await db.select(summaryFields).from(records).where(eq(records.kind, "stock-purchase"))
    .orderBy(desc(records.effectiveAt), desc(records.recordedAt), desc(records.id));
  return rows.map(serializeSummary);
}

export async function stockPurchaseDetails(db: PostgresJsDatabase, id: string): Promise<StockPurchase> {
  const [record] = await db.select({
    ...summaryFields,
    note: records.note,
    accountId: records.accountId,
    savedBy: records.actorName,
    backdatingReason: records.backdatingReason,
    voidedAt: records.voidedAt,
    voidedBy: records.voidedByName,
    voidReason: records.voidReason,
    receiptTotalMinor: purchaseReceipts.receiptTotalMinor,
    pantMinor: purchaseReceipts.pantMinor,
    returnedPantMinor: purchaseReceipts.returnedPantMinor,
  }).from(records)
    .innerJoin(purchaseReceipts, eq(purchaseReceipts.recordId, records.id))
    .where(and(eq(records.id, id), eq(records.kind, "stock-purchase")));
  if (!record) throw new RequestError("Stock purchase not found.", 404);

  const lines = await db.select({
    id: recordLines.id,
    productId: recordLines.productId,
    quantity: purchaseReceiptLines.packs,
    unitsPerPack: purchaseReceiptLines.unitsPerPack,
    netAmountMinor: purchaseReceiptLines.netAmountMinor,
    pantMinor: purchaseReceiptLines.pantMinor,
    note: recordLines.note,
  }).from(recordLines)
    .innerJoin(purchaseReceiptLines, eq(purchaseReceiptLines.recordLineId, recordLines.id))
    .where(eq(recordLines.recordId, id))
    .orderBy(asc(recordLines.position));
  const movements = (await recordMovements(db, id)).map(({ productId, quantity, unitCostMinor, balanceAfter, averageCostAfterMinor }) => ({
    productId, quantity, unitCostMinor, balanceBefore: balanceAfter - quantity, balanceAfter, averageCostAfterMinor,
  }));

  const { note, accountId, savedBy, backdatingReason, voidedAt, voidedBy, voidReason, receiptTotalMinor, pantMinor, returnedPantMinor } = record;
  return {
    ...serializeSummary(record), accountId, savedBy, backdatingReason, voidedAt: voidedAt?.toISOString() ?? null, voidedBy, voidReason,
    receiptTotalMinor, pantMinor, returnedPantMinor, note, lines, movements,
  };
}
