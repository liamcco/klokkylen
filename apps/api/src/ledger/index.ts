// The stock ledger (ADR 0003). This module is the only code that knows the stock rule: saving a record posts
// its stock movements with running balances and moving-average cost, and keeps each product's cached balance.
// Backdated records and voids re-post the later movements of the drinks they touch.
export { LedgerError } from "./errors";
export {
  post, voidRecord, type LineToPost, type PostedRecord, type RecordToPost, type VoidedRecordRow,
} from "./posting";
export {
  balanceAt, currentBalance, currentBalances, lastMovementAsOf, productMovements, recordMovements, type LedgerMovement,
} from "./reads";
export { savePrice, type PriceToSave } from "./prices";
export type { Running } from "./running";
