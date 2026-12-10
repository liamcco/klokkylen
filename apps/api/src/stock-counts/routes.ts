import {
  stockCountPaths,
  type SavedStockCount,
  type StockCountCorrectionResult,
  type StockCountDetail,
  type StockCountErrorBody,
  type StockCountErrorCode,
  type StockCountListItem,
  type ZeroCheckDrink,
} from "@klokkylen/contracts/stock-counts";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type { ViewerEnv } from "../auth/viewer";
import { RequestError, readBody, readEventTime, recordId } from "../http-input";
import { InventoryOperationConflict, inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { mountStockCountDraftRoutes } from "./draft-routes";
import { StockCountError } from "./errors";
import { readCorrection, readCountItems, readCountedAt } from "./input";
import { listStockCounts, stockCountDetails, stockForZeroCheck } from "./queries";
import { correctStockCount, recordStockCount } from "./save";

const commandStatus = {
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  STALE_REVISION: 409,
  DRAFT_CHANGED: 409,
  DRAFT_CLOSED: 409,
  DRAFT_EXPIRED: 409,
  DRAFT_REVIEW_REQUIRED: 409,
  DRAFT_UNDO_UNAVAILABLE: 409,
  DRAFT_UNDO_AVAILABLE: 409,
  CORRECTION_WINDOW_CLOSED: 409,
  OPENING_COST_CONFLICT: 409,
} as const;

function failure(code: StockCountErrorCode, error: string): StockCountErrorBody {
  return { code, error };
}

function serializeCount({ id, countedAt, savedAt, accountId }: Pick<Awaited<ReturnType<typeof recordStockCount>>, "id" | "countedAt" | "savedAt" | "accountId">): SavedStockCount {
  return { id, countedAt: countedAt.toISOString(), savedAt: savedAt.toISOString(), accountId };
}

function serializeDetails(count: Awaited<ReturnType<typeof stockCountDetails>>): StockCountDetail {
  const { savedBy, report, items } = count;
  return {
    ...serializeCount(count),
    savedBy,
    report: report?.decision && report.resolvedQuantity !== null
      ? { ...report, decision: report.decision, resolvedQuantity: report.resolvedQuantity, reportedAt: report.reportedAt.toISOString() }
      : null,
    items: items.map(({ previousCountedAt, corrections, ...item }) => ({
      ...item,
      previousCountedAt: previousCountedAt?.toISOString() ?? null,
      corrections: corrections.map(({ correctedAt, ...correction }) => ({
        ...correction, correctedAt: correctedAt.toISOString(),
      })),
    })),
  };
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
    if (error instanceof StockCountError) return c.json(failure(error.code, error.message), commandStatus[error.code]);
    console.error("Stock count request failed", error);
    return c.json(failure("STOCK_COUNT_REQUEST_FAILED", "Could not complete the stock count request."), 500);
  });

  routes.get("/", async (c) => c.json((await listStockCounts(db)).map((count): StockCountListItem => ({
    ...serializeCount(count), fromReport: count.fromReport,
  }))));

  routes.post("/", async (c) => {
    const body = await readBody(c);
    const countedAt = readCountedAt(body.countedAt);
    const items = readCountItems(body.items);
    const { accountId } = c.get("viewer");
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "stock-count", { countedAt, items });
    const count = await withInventoryOperation(db, operation, async (tx) =>
      serializeCount(await recordStockCount(tx, items, accountId, countedAt)));
    return c.json(count, 201);
  });

  routes.get(stockCountPaths.zeroCheck, async (c) => {
    const countedAt = readEventTime(c.req.query("countedAt"), "counted-at time");
    const drinks: ZeroCheckDrink[] = await stockForZeroCheck(db, countedAt);
    return c.json(drinks);
  });

  mountStockCountDraftRoutes(routes, db);

  routes.get(stockCountPaths.detail, async (c) => {
    const count = await stockCountDetails(db, recordId(c.req.param("id")));
    return c.json(serializeDetails(count));
  });

  routes.post(stockCountPaths.correction, async (c) => {
    const countId = recordId(c.req.param("id"));
    const productId = recordId(c.req.param("productId"));
    const correction = readCorrection(await readBody(c));
    const result: StockCountCorrectionResult = await correctStockCount(db, {
      countId, productId, accountId: c.get("viewer").accountId, ...correction,
    });
    return c.json(result, 201);
  });

  return routes;
}
