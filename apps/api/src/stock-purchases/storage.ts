import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";

// Version 1 JSON in stock_purchase_audit. Legacy snapshots may omit receipt line IDs and header pant.
export type StoredReceipt = {
  arrivedAt: string;
  receiptTotalMinor: number | null;
  receiptNote: string | null;
  legacyPantMinor?: number;
  legacyReturnedPantMinor?: number;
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
  { arrivedAt, receiptTotalMinor, receiptNote, pantMinor, returnedPantMinor }: {
    arrivedAt: Date;
    receiptTotalMinor: number | null;
    receiptNote: string | null;
    pantMinor: number | null;
    returnedPantMinor: number;
  },
  lines: StoredReceipt["lines"],
): StoredReceipt {
  return {
    arrivedAt: arrivedAt.toISOString(), receiptTotalMinor, receiptNote,
    ...(pantMinor !== null && { legacyPantMinor: pantMinor }),
    ...(returnedPantMinor !== 0 && { legacyReturnedPantMinor: returnedPantMinor }),
    lines,
  };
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
