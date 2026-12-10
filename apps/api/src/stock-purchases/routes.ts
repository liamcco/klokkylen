import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type { LedgerErrorCode } from "@klokkylen/contracts/ledger";
import {
  stockPurchasePaths, type StockPurchaseErrorBody, type StockPurchaseErrorCode,
} from "@klokkylen/contracts/stock-purchases";
import type { ViewerEnv } from "../auth/viewer";
import { RequestError, readBody, recordId } from "../http-input";
import { InventoryOperationConflict, inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { LedgerError } from "../ledger";
import { readStockPurchaseBody } from "./input";
import { listStockPurchases, stockPurchaseDetails } from "./queries";
import { saveStockPurchase } from "./save";

const ledgerStatus: Record<LedgerErrorCode, 400 | 409> = {
  FUTURE_EFFECTIVE_TIME: 400,
  BACKDATED_RECORD: 409,
};

function failure(code: StockPurchaseErrorCode, error: string): StockPurchaseErrorBody {
  return { code, error };
}

export function stockPurchaseRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("STOCK_PURCHASES_UNAVAILABLE", "Stock database is unavailable."), 503));
  routes.onError((error, c) => {
    if (error instanceof InventoryOperationConflict) return c.json(failure(error.code, error.message), 409);
    if (error instanceof RequestError) {
      return c.json(failure(error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT", error.message), error.status);
    }
    if (error instanceof LedgerError) return c.json(failure(error.code, error.message), ledgerStatus[error.code]);
    return c.json(failure("STOCK_PURCHASE_REQUEST_FAILED", "Could not complete the stock purchase request."), 500);
  });

  routes.get("/", async (c) => c.json(await listStockPurchases(db)));

  routes.get(stockPurchasePaths.detail, async (c) => c.json(await stockPurchaseDetails(db, recordId(c.req.param("id")))));

  routes.post("/", async (c) => {
    const input = readStockPurchaseBody(await readBody(c));
    const { accountId } = c.get("viewer");
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "stock-purchase-record", input);
    const saved = await withInventoryOperation(db, operation, async (tx) =>
      stockPurchaseDetails(tx, await saveStockPurchase(tx, input, accountId)));
    return c.json(saved, 201);
  });

  return routes;
}
