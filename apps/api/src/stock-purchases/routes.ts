import { desc, eq, getColumns } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { auditActorName } from "../auth/audit-actor-name";
import type { ViewerEnv } from "../auth/viewer";
import { stockPurchaseAudit, stockPurchases } from "../db/schema";
import { RequestError, readBody, readText, recordId } from "../http-input";
import { readStockPurchase } from "./input";
import { lineDetails } from "./lines";
import { inventoryAt, readLines } from "./queries";
import { StockPurchaseError } from "./errors";
import { saveStockPurchase } from "./save";
import { serializeReceipt, serializeStockPurchaseRevision } from "./storage";

export function stockPurchaseRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Stock purchase database is unavailable." }, 503));

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError || error instanceof StockPurchaseError) return c.json({ error: error.message }, error.status);
    console.error("Stock purchase request failed", error);
    return c.json({ error: "Could not complete the stock purchase request." }, 500);
  });

  routes.get("/", async (c) => c.json(await db.select({
    id: stockPurchases.id, arrivedAt: stockPurchases.arrivedAt, savedAt: stockPurchases.savedAt, revision: stockPurchases.revision,
  }).from(stockPurchases).orderBy(desc(stockPurchases.arrivedAt), desc(stockPurchases.savedAt), desc(stockPurchases.id))));

  routes.get("/:id", async (c) => {
    const id = recordId(c.req.param("id"));
    const detail = await db.transaction(async (tx) => {
      const [stockPurchase] = await tx.select({ ...getColumns(stockPurchases), savedBy: auditActorName(stockPurchases.actorName) }).from(stockPurchases).where(eq(stockPurchases.id, id));
      if (!stockPurchase) throw new RequestError("Stock purchase not found.", 404);
      const lines = (await readLines(tx, id)).map((line) => ({ id: line.id, ...lineDetails(line) }));
      const audit = await tx.select({ ...getColumns(stockPurchaseAudit), recordedBy: auditActorName(stockPurchaseAudit.actorName, stockPurchaseAudit.recordedBy) }).from(stockPurchaseAudit).where(eq(stockPurchaseAudit.stockPurchaseId, id))
        .orderBy(desc(stockPurchaseAudit.revision));
      const inventoryAtArrival = await inventoryAt(tx, [...new Set(lines.map((line) => line.productId))], stockPurchase.arrivedAt);
      return { id, savedAt: stockPurchase.savedAt, savedBy: stockPurchase.savedBy, revision: stockPurchase.revision, ...serializeReceipt(stockPurchase, lines), audit: audit.map(serializeStockPurchaseRevision), inventoryAtArrival };
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
    return c.json(detail);
  });

  routes.post("/", async (c) => c.json(await saveStockPurchase(db, readStockPurchase(await readBody(c)), c.get("viewer").accountId), 201));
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
