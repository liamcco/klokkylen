import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";

// JSON written to stock_purchase_audit. Keep existing field names readable across releases.
export type StoredReceipt = {
  arrivedAt: string;
  receiptTotalMinor: number | null;
  receiptNote: string | null;
  lines: {
    id?: string;
    productId: string;
    quantity: number;
    unitsPerPack: number | null;
    netAmountMinor: number;
    pantMinor: number | null;
    note: string | null;
  }[];
};

export type StoredInventoryValue = {
  productId: string;
  at: string;
  quantity: number;
  purchaseValueMinor: number | null;
  sellingValueMinor: number | null;
};

export type StoredInventorySnapshot = {
  values: StoredInventoryValue[];
  counts: {
    countId: string;
    productId: string;
    countedAt: string;
    expectedQuantity: number | null;
    inferredSales: number;
    stockAdjustment: number;
  }[];
};

export function serializeReceipt(
  { arrivedAt, receiptTotalMinor, receiptNote }: { arrivedAt: Date; receiptTotalMinor: number | null; receiptNote: string | null },
  lines: StoredReceipt["lines"],
): StoredReceipt {
  return { arrivedAt: arrivedAt.toISOString(), receiptTotalMinor, receiptNote, lines };
}

type AuditRow = {
  stockPurchaseId: string;
  accountId: string | null;
  revision: number;
  reason: string;
  recordedAt: Date;
  recordedBy: string | null;
  previousReceipt: StoredReceipt | null;
  previousInventory: StoredInventorySnapshot;
};

export function serializeStockPurchaseRevision({
  stockPurchaseId, accountId, revision, reason, recordedAt, recordedBy, previousReceipt, previousInventory,
}: AuditRow): StockPurchase["audit"][number] & { stockPurchaseId: string; accountId: string | null } {
  return { stockPurchaseId, accountId, revision, reason, recordedAt: recordedAt.toISOString(), recordedBy, previousReceipt, previousInventory };
}
