import type { ProductDetails } from "./catalogue";

export function isStockPurchaseProduct({ kind, container }: Pick<ProductDetails, "kind" | "container">) {
  return kind === "liquor" || container === "can";
}

export type StockPurchaseLine = {
  id?: string;
  productId: string;
  quantity: number;
  unitsPerPack: number | null;
  netAmountMinor: number;
  pantMinor: number | null;
  note: string | null;
};

export type StockPurchaseReceipt = {
  arrivedAt: string;
  receiptTotalMinor: number | null;
  receiptNote: string | null;
  legacyPantMinor?: number;
  legacyReturnedPantMinor?: number;
  lines: StockPurchaseLine[];
};

export type StockPurchaseSummary = {
  id: string;
  arrivedAt: string;
  savedAt: string;
  revision: number;
};

export type StockPurchase = StockPurchaseReceipt & StockPurchaseSummary & {
  savedBy: string | null;
  lines: (StockPurchaseLine & { id: string })[];
  inventoryAtArrival: InventoryValue[];
  audit: {
    revision: number;
    reason: string;
    recordedAt: string;
    recordedBy: string | null;
    previousReceipt: StockPurchaseReceipt | null;
    previousInventory: {
      values: InventoryValue[];
      counts: {
        countId: string;
        productId: string;
        countedAt: string;
        expectedQuantity: number | null;
        inferredSales: number;
        stockAdjustment: number;
      }[];
    };
  }[];
};

export type InventoryValue = {
  productId: string;
  at: string;
  quantity: number;
  purchaseValueMinor: number | null;
  sellingValueMinor: number | null;
};

export function stockPurchaseUnits(line: Pick<StockPurchaseLine, "quantity" | "unitsPerPack">) {
  return line.quantity * (line.unitsPerPack ?? 1);
}

export const defaultCanPantMinor = 200;

export function canPant(line: Pick<StockPurchaseLine, "quantity" | "unitsPerPack">, rate = defaultCanPantMinor) {
  return stockPurchaseUnits(line) * rate;
}

export function recordedReceiptAmount(receipt: {
  lines: readonly Pick<StockPurchaseLine, "netAmountMinor" | "pantMinor">[];
}) {
  return receipt.lines.reduce((total, line) => total + line.netAmountMinor + (line.pantMinor ?? 0), 0);
}
