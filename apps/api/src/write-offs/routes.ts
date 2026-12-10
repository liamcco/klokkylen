import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { parseWriteOffBody } from "@klokkylen/contracts/write-off-wire";
import { writeOffPaths, type WriteOffErrorBody, type WriteOffErrorCode, type WriteOffKind } from "@klokkylen/contracts/write-offs";
import type { ViewerEnv } from "../auth/viewer";
import { RequestError, readBody, recordId } from "../http-input";
import { InventoryOperationConflict, inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { LedgerError } from "../ledger";
import { ledgerErrorStatus } from "../records/routes";
import { listWriteOffs, writeOffDetails } from "./queries";
import { saveWriteOff } from "./save";

function failure(code: WriteOffErrorCode, error: string): WriteOffErrorBody {
  return { code, error };
}

/** Routes of one write-off kind: list, detail and save. Voiding goes through the generic `/records/:id/void`. */
export function writeOffRoutes(db: PostgresJsDatabase | undefined, kind: WriteOffKind) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("WRITE_OFFS_UNAVAILABLE", "Stock database is unavailable."), 503));
  routes.onError((error, c) => {
    if (error instanceof InventoryOperationConflict) return c.json(failure(error.code, error.message), 409);
    if (error instanceof RequestError) {
      return c.json(failure(error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT", error.message), error.status);
    }
    if (error instanceof LedgerError) return c.json(failure(error.code, error.message), ledgerErrorStatus[error.code]);
    return c.json(failure("WRITE_OFF_REQUEST_FAILED", "Could not complete the request."), 500);
  });

  routes.get("/", async (c) => c.json(await listWriteOffs(db, kind)));

  routes.get(writeOffPaths.detail, async (c) => {
    const id = recordId(c.req.param("id"));
    return c.json(await db.transaction((tx) => writeOffDetails(tx, kind, id), {
      isolationLevel: "repeatable read", accessMode: "read only",
    }));
  });

  routes.post("/", async (c) => {
    const parsed = parseWriteOffBody(kind, await readBody(c));
    if ("error" in parsed) throw new RequestError(parsed.error, parsed.status);
    const input = parsed.value;
    const { accountId } = c.get("viewer");
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, `${kind}-record`, input);
    const saved = await withInventoryOperation(db, operation, async (tx) =>
      writeOffDetails(tx, kind, await saveWriteOff(tx, kind, input, accountId)));
    return c.json(saved, 201);
  });

  return routes;
}
