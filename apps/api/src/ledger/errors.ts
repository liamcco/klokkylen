import type { LedgerErrorCode } from "@klokkylen/contracts/ledger";

export class LedgerError extends Error {
  constructor(readonly code: LedgerErrorCode, message: string) {
    super(message);
  }
}
