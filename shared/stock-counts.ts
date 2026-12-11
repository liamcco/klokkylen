import type { LedgerErrorCode, RecordAudit, RecordStatus, StockMovement } from "./ledger";

export const maxStockQuantity = 2147483647;

export const stockCountPaths = {
  base: "/stock-counts",
  /** Expected stock of every drink at a time, read by the Count review. `?at=` defaults to now. */
  expected: "/expected",
  bottles: "/bottles",
  expectedBottles: "/expected-bottles",
  detail: "/:id",
} as const;

/**
 * A drink's expected stock at a count's effective time: the balance the saved records give just before the count,
 * or null while the drink has no history then. A count of a drink without history records its Opening stock.
 */
export type ExpectedStock = {
  id: string;
  name: string;
  active: boolean;
  expectedStock: number | null;
};

/** Uncounted drinks a full count's Zero check must resolve: any with known stock, inactive ones only while some is expected. */
export function needsZeroCheck({ active, expectedStock }: Pick<ExpectedStock, "active" | "expectedStock">) {
  return expectedStock !== null && (active || expectedStock > 0);
}

export type SaveStockCountBody = {
  /** When the drinks were counted. Omit it to count at the time the count is saved. */
  effectiveAt?: string;
  /** A Partial stock count (Delinventering) saves only the drinks counted, without a Zero check. */
  partial: boolean;
  items: {
    productId: string;
    quantity: number;
    note?: string | null;
    /** Cost per unit of a drink's Opening stock. Omit it to use the drink's Förvalt inköpspris. */
    openingUnitCostMinor?: number | null;
  }[];
  bottles?: BottleObservation[];
  foundBottles?: FoundBottleObservation[];
  note?: string | null;
  /** Required when the effective time is more than 7 days ago. */
  backdatingReason?: string | null;
};

export type CountableBottle = {
  bottleId: string;
  productId: string;
  productName: string;
  volumeMl: number;
  arrivedAt: string;
};

export type ExpectedBottle = CountableBottle & { remainingMl: number };

export type BottleObservation = { bottleId: string; remainingMl: number };

export type FoundBottleObservation = { productId: string; remainingMl: number };

export type StockCountBottle = BottleObservation & {
  productId: string;
  productName: string;
  volumeMl: number;
  found: boolean;
  expectedMl: number | null;
  differenceMl: number | null;
};

export type StockCountSummary = {
  id: string;
  status: RecordStatus;
  effectiveAt: string;
  recordedAt: string;
  partial: boolean;
  /** The count resolves a member's Empty report. */
  fromReport: boolean;
};

export type StockCountItem = {
  productId: string;
  productName: string;
  /** The counted quantity. */
  quantity: number;
  note: string | null;
  /** Expected stock just before the count, and the count difference. Null once the count is void. */
  expectedQuantity: number | null;
  difference: number | null;
  /** The count started tracking the drink: its quantity is the Opening stock. */
  openingStock: boolean;
  /** Cost per unit of the count's movement: a surplus's value, otherwise the average cost. Null once void. */
  unitCostMinor: number | null;
  /** A surplus valued at 0 because the drink had no average cost and no Förvalt inköpspris. */
  unknownCost: boolean;
  /** Stored surplus cost available when re-entering a voided count. */
  fallbackCostMinor?: number | null;
};

export type StockCountReport = Pick<PendingEmptyReport, "id" | "productId" | "reportedAt" | "reportedBy"> & {
  decision: "confirmed" | "denied";
  resolvedQuantity: number;
};

export type StockCount = StockCountSummary & RecordAudit & {
  accountId: string | null;
  note: string | null;
  report: StockCountReport | null;
  items: StockCountItem[];
  bottles: StockCountBottle[];
  movements: StockMovement[];
};

export type PendingEmptyReport = {
  id: string;
  productId: string;
  productName: string;
  reportedAt: string;
  reportedBy: string | null;
};

export type StockCountErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  /** A full count left out a drink the Zero check covers. */
  | "ZERO_CHECK_REQUIRED"
  | LedgerErrorCode
  | "STOCK_COUNTS_UNAVAILABLE"
  | "STOCK_COUNT_REQUEST_FAILED";

export type StockCountErrorBody = { code: StockCountErrorCode; error: string };
