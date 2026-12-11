import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { stockCountPaths, type StockCountErrorBody, type StockCountErrorCode } from "@klokkylen/contracts/stock-counts";
import type { ViewerEnv } from "../auth/viewer";
import { RequestError, readBody, readEventTime, recordId } from "../http-input";
import { InventoryOperationConflict, inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { bottlesAt, LedgerError } from "../ledger";
import { ledgerErrorStatus } from "../records/routes";
import { readStockCountBody } from "./input";
import { expectedStock, listStockCounts, stockCountDetails } from "./queries";
import { saveStockCount, ZeroCheckRequired } from "./save";

function failure(code: StockCountErrorCode, error: string): StockCountErrorBody {
  return { code, error };
}

export function stockCountRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("STOCK_COUNTS_UNAVAILABLE", "Stock database is unavailable."), 503));
  routes.onError((error, c) => {
    if (error instanceof InventoryOperationConflict) return c.json(failure(error.code, error.message), 409);
    if (error instanceof RequestError) {
      return c.json(failure(error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT", error.message), error.status);
    }
    if (error instanceof LedgerError) return c.json(failure(error.code, error.message), ledgerErrorStatus[error.code]);
    if (error instanceof ZeroCheckRequired) return c.json(failure(error.code, error.message), 409);
    return c.json(failure("STOCK_COUNT_REQUEST_FAILED", "Could not complete the stock count request."), 500);
  });

  routes.get("/", async (c) => c.json(await listStockCounts(db)));

  routes.get(stockCountPaths.expected, async (c) => {
    const at = c.req.query("at");
    return c.json(await expectedStock(db, at === undefined ? null : readEventTime(at, "count time")));
  });

  for (const path of [stockCountPaths.bottles, stockCountPaths.expectedBottles]) {
    routes.get(path, async (c) => {
      const at = c.req.query("at");
      const view = path === stockCountPaths.bottles ? "blind-count"
        : c.req.query("view") === "write-off" ? "write-off" : "count-review";
      const bottles = await bottlesAt(db, at === undefined ? null : readEventTime(at, "record time"), view);
      return c.json(bottles.map(({ remainingMl, arrivedAt, ...bottle }) => ({
        ...bottle, arrivedAt: arrivedAt.toISOString(), ...(path === stockCountPaths.expectedBottles && { remainingMl }),
      })));
    });
  }

  routes.get(stockCountPaths.detail, async (c) => {
    const id = recordId(c.req.param("id"));
    return c.json(await db.transaction((tx) => stockCountDetails(tx, id), {
      isolationLevel: "repeatable read", accessMode: "read only",
    }));
  });

  routes.post("/", async (c) => {
    const input = readStockCountBody(await readBody(c));
    const { accountId } = c.get("viewer");
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "stock-count-record", input);
    const saved = await withInventoryOperation(db, operation, async (tx) =>
      stockCountDetails(tx, await saveStockCount(tx, input, accountId)));
    return c.json({ ...saved, bottles: saved.bottles ?? [] }, 201);
  });

  return routes;
}
