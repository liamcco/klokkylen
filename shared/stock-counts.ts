export const maxStockQuantity = 2147483647;

export type StockCountSummary = {
  id: string;
  countedAt: string;
  savedAt: string;
};

export type ZeroCheckDrink = {
  id: string;
  name: string;
  active: boolean;
  expectedStock: number | null;
};

export type StockObservation = {
  quantity: number;
  note: string | null;
};

export type StockCountCorrection = {
  revision: number;
  previousQuantity: number;
  previousOpeningUnitCostMinor: number | null;
  previousNote: string | null;
  reason: string | null;
  correctedBy: string | null;
  correctedAt: string;
};

export type StockCountItem = StockObservation & {
  productId: string;
  productName: string;
  openingUnitCostMinor: number | null;
  openingCostCountId: string | null;
  revision: number;
  previousCountedAt: string | null;
  expectedQuantity: number | null;
  inferredSales: number;
  stockAdjustment: number;
  corrections: StockCountCorrection[];
};

export type StockCount = StockCountSummary & {
  savedBy: string | null;
  report: Pick<PendingEmptyReport, "id" | "productId" | "reportedAt" | "reportedBy"> & { decision: "confirmed" | "denied"; resolvedQuantity: number } | null;
  items: StockCountItem[];
};

export type PendingEmptyReport = {
  id: string;
  productId: string;
  productName: string;
  reportedAt: string;
  reportedBy: string | null;
};

// Uncounted drinks the zero check must confirm: any with known stock, inactive ones only while some is expected.
export function needsZeroCheck({ active, expectedStock }: { active: boolean; expectedStock: number | null }) {
  return expectedStock !== null && (active || expectedStock > 0);
}

export const stockCountPaths = {
  base: "/stock-counts",
  zeroCheck: "/zero-check",
  detail: "/:id",
  correction: "/:id/items/:productId/corrections",
} as const;

export type SaveStockCountBody = {
  countedAt?: string;
  items: { productId: string; quantity: number; note?: string | null }[];
};

export type CorrectStockCountBody = {
  revision: number;
  quantity: number;
  note?: string | null;
  openingUnitCostMinor?: number | null;
  reason?: string | null;
};

export type SavedStockCount = StockCountSummary & { accountId: string | null };
export type StockCountListItem = SavedStockCount & { fromReport: boolean };
export type StockCountDetail = StockCount & { accountId: string | null };
export type StockCountCorrectionResult = { id: string };

export type StockCountErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "STALE_REVISION"
  | "DRAFT_CHANGED"
  | "DRAFT_CLOSED"
  | "DRAFT_EXPIRED"
  | "DRAFT_REVIEW_REQUIRED"
  | "DRAFT_UNDO_UNAVAILABLE"
  | "DRAFT_UNDO_AVAILABLE"
  | "CORRECTION_WINDOW_CLOSED"
  | "OPENING_COST_CONFLICT"
  | "STOCK_COUNTS_UNAVAILABLE"
  | "STOCK_COUNT_REQUEST_FAILED";

export type StockCountErrorBody = { code: StockCountErrorCode; error: string };

export type StockCountDraftItem = {
  productId: string;
  quantity: number | null;
  note: string | null;
  revision: number;
  changedBy: string | null;
  changedAt: string;
  countedAt: string | null;
  countedBy: string | null;
};

export type StockCountDraft = {
  id: string;
  openedAt: string;
} & (
  | { state: "active"; revision: number; items: StockCountDraftItem[] }
  | { state: "expired"; activeEditors: number }
  | { state: "finished"; countId: string; undoUntil: string | null }
);

export const stockCountDraftPaths = {
  base: "/draft",
  draft: "/draft/:draftId",
  join: "/draft/:draftId/join",
  item: "/draft/:draftId/items/:productId",
  review: "/draft/:draftId/review",
  finish: "/draft/:draftId/finish",
  undo: "/draft/:draftId/undo",
} as const;

export type StockCountDraftEdit =
  | { action: "add" }
  | { action: "update"; revision: number | null; quantity: number | null; note: string | null }
  | { action: "remove"; revision: number };

export type StockCountDraftReview = {
  revision: number;
  zeroCheck: ZeroCheckDrink[];
  purchaseProducts: string[];
  purchaseToken: string;
};
