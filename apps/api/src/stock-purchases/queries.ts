import { and, asc, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { StockPurchase, StockPurchaseSummary } from "@klokkylen/contracts/stock-purchases";
import { purchaseReceiptLines, purchaseReceipts, recordLines, records, suppliers } from "../db/schema";
import { RequestError } from "../http-input";
import { recordMovements } from "../ledger";

const summaryFields = {
  id: records.id, status: records.status, effectiveAt: records.effectiveAt, recordedAt: records.recordedAt,
  supplierId: suppliers.id, supplierName: suppliers.name,
};

function serializeSummary({ id, status, effectiveAt, recordedAt, supplierId, supplierName }: {
  id: string; status: StockPurchaseSummary["status"]; effectiveAt: Date; recordedAt: Date;
  supplierId: string | null; supplierName: string | null;
}): StockPurchaseSummary {
  return {
    id, status, effectiveAt: effectiveAt.toISOString(), recordedAt: recordedAt.toISOString(),
    supplier: supplierId === null || supplierName === null ? null : { id: supplierId, name: supplierName },
  };
}

export async function listStockPurchases(db: PostgresJsDatabase): Promise<StockPurchaseSummary[]> {
  const rows = await db.select(summaryFields).from(records).leftJoin(suppliers, eq(suppliers.id, records.supplierId))
    .where(eq(records.kind, "stock-purchase"))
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
    .leftJoin(suppliers, eq(suppliers.id, records.supplierId))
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
  const movements = (await recordMovements(db, id)).map(({ productId, bottleId, quantity, unitCostMinor, balanceAfter, averageCostAfterMinor }) => ({
    productId, bottleId, quantity, unitCostMinor, balanceBefore: balanceAfter - quantity, balanceAfter, averageCostAfterMinor,
  }));

  const { note, accountId, savedBy, backdatingReason, voidedAt, voidedBy, voidReason, receiptTotalMinor, pantMinor, returnedPantMinor } = record;
  return {
    ...serializeSummary(record), accountId, savedBy, backdatingReason, voidedAt: voidedAt?.toISOString() ?? null, voidedBy, voidReason,
    receiptTotalMinor, pantMinor, returnedPantMinor, note, lines, movements,
  };
}
