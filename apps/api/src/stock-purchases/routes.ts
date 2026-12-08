import { and, asc, desc, eq, getColumns, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { accountName } from "../auth/account-name";
import type { ViewerEnv } from "../auth/viewer";
import { catalogueChanges, products, stockPurchaseAudit, stockPurchaseLines, stockPurchases } from "../db/schema";
import { RequestError, readBody, readText, recordId } from "../http-input";
import { canPant, defaultCanPantMinor, type StockPurchaseReceipt } from "../../../../shared/stock-purchases";
import { maxStockQuantity } from "../../../../shared/stock-counts";
import { isOutsideCorrectionWindow } from "../../../../shared/corrections";
import { lockInventory } from "../liquor/bottles";
import { clearPendingReports, pendingReportStock } from "../reports/reports";
import { lineDetails, saveLines } from "./lines";
import { readStockPurchase } from "./input";
import { inventoryAt, snapshotInventory } from "./queries";

function readLines(db: PostgresJsDatabase, id: string) {
  return db.select().from(stockPurchaseLines).where(eq(stockPurchaseLines.stockPurchaseId, id)).orderBy(asc(stockPurchaseLines.position));
}

function receiptOf(stockPurchase: Pick<typeof stockPurchases.$inferSelect, "arrivedAt" | "receiptTotalMinor" | "receiptNote">, lines: StockPurchaseReceipt["lines"]): StockPurchaseReceipt {
  const { arrivedAt, receiptTotalMinor, receiptNote } = stockPurchase;
  return { arrivedAt: arrivedAt.toISOString(), receiptTotalMinor, receiptNote, lines };
}

export function stockPurchaseRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Stock purchase database is unavailable." }, 503));

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    console.error("Stock purchase request failed", error);
    return c.json({ error: "Could not complete the stock purchase request." }, 500);
  });

  routes.get("/", async (c) => c.json(await db.select({
    id: stockPurchases.id, arrivedAt: stockPurchases.arrivedAt, savedAt: stockPurchases.savedAt, revision: stockPurchases.revision,
  }).from(stockPurchases).orderBy(desc(stockPurchases.arrivedAt), desc(stockPurchases.savedAt), desc(stockPurchases.id))));

  routes.get("/:id", async (c) => {
    const id = recordId(c.req.param("id"));
    const detail = await db.transaction(async (tx) => {
      const [stockPurchase] = await tx.select({ ...getColumns(stockPurchases), savedBy: accountName(stockPurchases.accountId) }).from(stockPurchases).where(eq(stockPurchases.id, id));
      if (!stockPurchase) throw new RequestError("Stock purchase not found.", 404);
      const lines = (await readLines(tx, id)).map((line) => ({ id: line.id, ...lineDetails(line) }));
      const audit = await tx.select({ ...getColumns(stockPurchaseAudit), recordedBy: accountName(stockPurchaseAudit.accountId, stockPurchaseAudit.recordedBy) }).from(stockPurchaseAudit).where(eq(stockPurchaseAudit.stockPurchaseId, id))
        .orderBy(desc(stockPurchaseAudit.revision));
      const inventoryAtArrival = await inventoryAt(tx, [...new Set(lines.map((line) => line.productId))], stockPurchase.arrivedAt);
      return { id, savedAt: stockPurchase.savedAt, savedBy: stockPurchase.savedBy, revision: stockPurchase.revision, ...receiptOf(stockPurchase, lines), audit, inventoryAtArrival };
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
    return c.json(detail);
  });

  const database = db;

  async function saveStockPurchase(body: Record<string, unknown>, accountId: string | null, id?: string) {
    const { lines: submitted, ...header } = readStockPurchase(body);
    const reason = id ? readText(body.reason, "Correction reason", 1000) : "Stock purchase entered";

    return database.transaction(async (tx) => {
      await lockInventory(tx);

      const previousLines = id ? await readLines(tx, id) : [];
      const productIds = [...new Set([...submitted, ...previousLines].map((line) => line.productId))];
      const registered = await tx.select({ id: products.id, kind: products.kind, container: products.container })
        .from(products).where(inArray(products.id, productIds));
      if (registered.length !== productIds.length) throw new RequestError("Choose a registered product for each line.");

      const byId = new Map(registered.map((product) => [product.id, product]));
      const lines = submitted.map(({ pantPerCanMinor, purchasePriceMinor: _purchasePriceMinor, ...line }) => {
        const isCan = byId.get(line.productId)?.container === "can";
        if (!isCan && pantPerCanMinor !== null) throw new RequestError("Pant applies only to cans.");
        const pantMinor = isCan ? canPant(line, pantPerCanMinor ?? defaultCanPantMinor) : null;
        if (pantMinor !== null && pantMinor > maxStockQuantity) throw new RequestError("The pant amount on a line is too large.");
        return { ...line, pantMinor };
      });

      let previousReceipt: StockPurchaseReceipt | null = null;
      let revision = 1;
      if (id) {
        const [previous] = await tx.select().from(stockPurchases).where(eq(stockPurchases.id, id));
        if (!previous) throw new RequestError("Stock purchase not found.", 404);
        const now = Date.now();
        if (isOutsideCorrectionWindow(previous.arrivedAt, now)) {
          throw new RequestError("Stock purchases older than 30 days are read-only.", 409);
        }
        if (isOutsideCorrectionWindow(header.arrivedAt, now)) {
          throw new RequestError("Choose an arrival time within the last 30 days for this correction.", 409);
        }
        if (body.revision !== previous.revision) throw new RequestError("This stock purchase changed. Reload it and try again.", 409);
        previousReceipt = receiptOf(previous, previousLines.map((line) => ({ ...lineDetails(line), id: line.id })));
        revision = previous.revision + 1;
        const sameLineOrder = lines.every((line, position) => line.id === undefined || line.id === previousLines[position]?.id);
        const previousFacts = receiptOf(previous, previousLines.map(lineDetails));
        if (sameLineOrder && JSON.stringify(previousFacts) === JSON.stringify(receiptOf({ ...previous, ...header }, lines.map(lineDetails)))) {
          throw new RequestError("Change at least one stock purchase field.");
        }
      }

      const from = previousReceipt && new Date(previousReceipt.arrivedAt) < header.arrivedAt
        ? new Date(previousReceipt.arrivedAt) : header.arrivedAt;
      const previousInventory = await snapshotInventory(tx, productIds, from);
      const reportsBefore = await pendingReportStock(tx, productIds);
      const [stockPurchase] = id
        ? await tx.update(stockPurchases).set({ ...header, revision }).where(eq(stockPurchases.id, id)).returning()
        : await tx.insert(stockPurchases).values({ ...header, returnedPantMinor: 0, accountId }).returning();
      if (!stockPurchase) throw new Error("Stock purchase save returned no record.");

      await saveLines(tx, stockPurchase, previousLines, lines, byId, reason, accountId);
      if (reportsBefore.length) {
        const before = new Map(reportsBefore.map(({ id, quantity }) => [id, quantity]));
        const after = await pendingReportStock(tx, [...before.keys()]);
        await clearPendingReports(tx, after.filter(({ id, quantity }) => quantity > before.get(id)!).map(({ id }) => id));
      }
      const prices = new Map<string, number>();
      for (const { productId, purchasePriceMinor } of submitted) {
        if (purchasePriceMinor !== undefined && purchasePriceMinor > 0) prices.set(productId, purchasePriceMinor);
      }
      for (const [productId, purchasePriceMinor] of prices) {
        const [changed] = await tx.update(products).set({ purchasePriceMinor }).where(and(
          eq(products.id, productId),
          sql`${products.purchasePriceMinor} is distinct from ${purchasePriceMinor}`,
        )).returning({ id: products.id });
        if (changed) await tx.insert(catalogueChanges).values({ productId, action: "purchase-price", accountId });
      }
      await tx.insert(stockPurchaseAudit).values({ stockPurchaseId: stockPurchase.id, revision, previousReceipt, previousInventory, reason, accountId });
      return { id: stockPurchase.id };
    });
  }

  routes.post("/", async (c) => c.json(await saveStockPurchase(await readBody(c), c.get("viewer").accountId), 201));
  routes.post("/:id/corrections", async (c) => c.json(
    await saveStockPurchase(await readBody(c), c.get("viewer").accountId, recordId(c.req.param("id"))), 201,
  ));

  return routes;
}
