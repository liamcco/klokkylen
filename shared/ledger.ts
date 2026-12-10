/** Errors any record write can return from the stock ledger. */
export type LedgerErrorCode =
  | "FUTURE_EFFECTIVE_TIME"
  | "BACKDATED_RECORD";

export type RecordStatus = "saved" | "void";

/** A record may take effect up to this long after the server's clock; the save then clamps it to the recorded time. */
export const maxEffectiveLeadMs = 5 * 60_000;

/** One drink's change in stock caused by a saved record. */
export type StockMovement = {
  productId: string;
  quantity: number;
  unitCostMinor: number;
  balanceBefore: number;
  balanceAfter: number;
  averageCostAfterMinor: number;
};
