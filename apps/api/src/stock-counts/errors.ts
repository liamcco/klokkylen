import type { StockCountErrorCode } from "@klokkylen/contracts/stock-counts";

export class StockCountError extends Error {
  constructor(
    readonly code: Extract<StockCountErrorCode,
      "INVALID_INPUT" | "NOT_FOUND" | "STALE_REVISION" | `DRAFT_${string}` | "CORRECTION_WINDOW_CLOSED" | "OPENING_COST_CONFLICT">,
    message: string,
  ) {
    super(message);
  }
}
