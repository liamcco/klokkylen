import { desc } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type { ViewerEnv } from "../auth/viewer";
import { stockPurchases } from "../db/schema";
import { RequestError, readBody, readText, recordId } from "../http-input";
import { InventoryOperationConflict, inventoryOperation } from "../inventory/operations";
import { readStockPurchase } from "./input";
import { stockPurchaseDetails } from "./queries";
import { StockPurchaseError } from "./errors";
import { saveStockPurchase } from "./save";

export function stockPurchaseRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Stock purchase database is unavailable." }, 503));

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError((error, c) => {
    if (error instanceof InventoryOperationConflict) return c.json({ code: error.code, error: error.message }, 409);
    if (error instanceof RequestError || error instanceof StockPurchaseError) return c.json({ error: error.message }, error.status);
    console.error("Stock purchase request failed", error);
    return c.json({ error: "Could not complete the stock purchase request." }, 500);
  });

  routes.get("/", async (c) => c.json(await db.select({
    id: stockPurchases.id, arrivedAt: stockPurchases.arrivedAt, savedAt: stockPurchases.savedAt, revision: stockPurchases.revision,
  }).from(stockPurchases).orderBy(desc(stockPurchases.arrivedAt), desc(stockPurchases.savedAt), desc(stockPurchases.id))));

  routes.get("/:id", async (c) => {
    const id = recordId(c.req.param("id"));
    return c.json(await stockPurchaseDetails(db, id));
  });

  routes.post("/", async (c) => {
    const draft = readStockPurchase(await readBody(c));
    const { accountId } = c.get("viewer");
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "stock-purchase", draft);
    return c.json(await saveStockPurchase(db, draft, accountId, undefined, operation), 201);
  });
  routes.post("/:id/corrections", async (c) => {
    const body = await readBody(c);
    const stockPurchase = await saveStockPurchase(db, readStockPurchase(body), c.get("viewer").accountId, {
      id: recordId(c.req.param("id")),
      revision: typeof body.revision === "number" ? body.revision : undefined,
      reason: readText(body.reason, "Correction reason", 1000),
    });
    return c.json(stockPurchase, 201);
  });

  return routes;
}
