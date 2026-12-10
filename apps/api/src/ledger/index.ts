// The stock ledger (ADR 0003). This module is the only code that knows the stock rule: saving a record posts
// its stock movements with running balances and moving-average cost, and keeps each product's cached balance.
// Liquor moves in ml per bottle: each bottle keeps its own cost and caches its remaining ml, and a liquor product's
// balance is the sum over its bottles. Backdated records and voids re-post the later movements of the drinks they touch.
export { LedgerError } from "./errors";
export {
  databaseTime, recordTimes, post, voidRecord, type ArrivingBottles, type KindToPost, type LineToPost, type PostedRecord, type RecordToPost, type VoidedRecordRow,
} from "./posting";
export {
  balanceAt, bottleRemainingAt, currentBalance, currentBalances, lastMovementAsOf, bottlesAt, productBottles, productMovements,
  recordMovements, type LedgerMovement,
} from "./reads";
export { savePrice, type PriceToSave } from "./prices";
export type { Running } from "./running";
