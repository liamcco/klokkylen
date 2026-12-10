import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import {
  recordPaths, type LedgerErrorCode, type RecordErrorBody, type RecordErrorCode, type VoidedRecord,
} from "@klokkylen/contracts/ledger";
import { parseVoidRecordBody } from "@klokkylen/contracts/ledger-wire";
import type { ViewerEnv } from "../auth/viewer";
import { RequestError, readBody, recordId } from "../http-input";
import { InventoryOperationConflict, inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { LedgerError, voidRecord } from "../ledger";

/** HTTP status of each ledger error, shared by every record write. */
export const ledgerErrorStatus: Record<LedgerErrorCode, 400 | 409> = {
  FUTURE_EFFECTIVE_TIME: 400,
  REASON_REQUIRED: 400,
  RECORD_ALREADY_VOID: 409,
};

function failure(code: RecordErrorCode, error: string): RecordErrorBody {
  return { code, error };
}

/** Writes that apply to a record of any kind. */
export function recordRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("RECORDS_UNAVAILABLE", "Stock database is unavailable."), 503));
  routes.onError((error, c) => {
    if (error instanceof InventoryOperationConflict) return c.json(failure(error.code, error.message), 409);
    if (error instanceof RequestError) {
      return c.json(failure(error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT", error.message), error.status);
    }
    if (error instanceof LedgerError) return c.json(failure(error.code, error.message), ledgerErrorStatus[error.code]);
    return c.json(failure("RECORD_REQUEST_FAILED", "Could not complete the record request."), 500);
  });

  routes.post(recordPaths.void, async (c) => {
    const id = recordId(c.req.param("id"));
    const parsed = parseVoidRecordBody(await readBody(c));
    if ("error" in parsed) {
      throw parsed.code === "REASON_REQUIRED" ? new LedgerError(parsed.code, parsed.error) : new RequestError(parsed.error);
    }
    const { accountId } = c.get("viewer");
    const { reason } = parsed.value;
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "record-void", { id, reason });
    const voided = await withInventoryOperation(db, operation, async (tx): Promise<VoidedRecord> => {
      const row = await voidRecord(tx, { recordId: id, reason, accountId });
      if (!row) throw new RequestError("Record not found.", 404);
      return {
        ...row, status: "void",
        effectiveAt: row.effectiveAt.toISOString(), recordedAt: row.recordedAt.toISOString(), voidedAt: row.voidedAt.toISOString(),
      };
    });
    return c.json(voided);
  });

  return routes;
}
