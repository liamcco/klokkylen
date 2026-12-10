// The stock ledger (ADR 0003). This module is the only code that knows the stock rule: saving a record posts
// its stock movements with running balances and moving-average cost, and keeps each product's cached balance.
export { LedgerError } from "./errors";
export { post, type LineToPost, type PostedRecord, type RecordToPost } from "./posting";
export {
  balanceAt, currentBalance, currentBalances, productMovements, recordMovements, type LedgerMovement,
} from "./reads";
export type { Running } from "./running";
