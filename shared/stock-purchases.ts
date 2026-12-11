import type { ProductDetails } from "./catalogue";
import type { Supplier, SupplierChoice } from "./suppliers";
import type { LedgerErrorCode, RecordAudit, RecordStatus, StockMovement } from "./ledger";

export const stockPurchasePaths = {
  base: "/stock-purchases",
  detail: "/:id",
} as const;

/** Most liquor bottles an Inköp line can bring. */
export const maxLiquorBottlesPerLine = 1000;

/**
 * Drinks an Inköp can record: unit drinks, and liquor with a known bottle volume, since each liquor unit arrives as
 * a bottle holding its full volume.
 */
export function isStockPurchaseProduct({ kind, volumeMl }: Pick<ProductDetails, "kind" | "volumeMl">) {
  return kind === "unit" || (volumeMl ?? 0) > 0;
}

export type StockPurchaseLine = {
  productId: string;
  /** Packs, or units when the line has no pack size. */
  quantity: number;
  unitsPerPack: number | null;
  /** The line amount excluding pant. */
  netAmountMinor: number;
  pantMinor: number | null;
  note: string | null;
};

export type SaveStockPurchaseBody = {
  effectiveAt: string;
  lines: (Pick<StockPurchaseLine, "productId" | "quantity" | "netAmountMinor"> & {
    unitsPerPack?: number | null;
    /** The entered price per unit, saved as the drink's Förvalt inköpspris. */
    purchasePriceMinor?: number;
    /** Pant per can. Omit it to use the default rate. */
    pantPerCanMinor?: number | null;
    note?: string | null;
  })[];
  /** Omit it for an Inköp without a supplier. */
  supplier?: SupplierChoice | null;
  receiptTotalMinor?: number | null;
  /** Pant entered for the whole receipt instead of per line. */
  pantMinor?: number | null;
  returnedPantMinor?: number;
  note?: string | null;
  /** Required when the effective time is more than 7 days ago. */
  backdatingReason?: string | null;
};

export type StockPurchaseReceipt = {
  receiptTotalMinor: number | null;
  pantMinor: number | null;
  returnedPantMinor: number;
  note: string | null;
  lines: StockPurchaseLine[];
};

export type StockPurchaseSummary = {
  id: string;
  status: RecordStatus;
  effectiveAt: string;
  recordedAt: string;
  supplier: Supplier | null;
};

export type StockPurchase = StockPurchaseSummary & StockPurchaseReceipt & RecordAudit & {
  accountId: string | null;
  lines: (StockPurchaseLine & { id: string })[];
  movements: StockMovement[];
};

export type StockPurchaseErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | LedgerErrorCode
  | "STOCK_PURCHASES_UNAVAILABLE"
  | "STOCK_PURCHASE_REQUEST_FAILED";

export type StockPurchaseErrorBody = { code: StockPurchaseErrorCode; error: string };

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
