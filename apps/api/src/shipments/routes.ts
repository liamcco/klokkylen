import { and, asc, desc, eq, getColumns, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { accountName } from "../auth/account-name";
import type { ViewerEnv } from "../auth/viewer";
import { catalogueChanges, products, shipmentAudit, shipmentLines, shipments } from "../db/schema";
import { RequestError, readBody, readText, recordId } from "../http-input";
import { canPant, defaultCanPantMinor, type ShipmentReceipt } from "../../../../shared/shipments";
import { maxStockQuantity } from "../../../../shared/stock-counts";
import { isOutsideCorrectionWindow } from "../../../../shared/corrections";
import { lockInventory } from "../liquor/bottles";
import { clearPendingReports, pendingReportStock } from "../reports/reports";
import { lineDetails, saveLines } from "./lines";
import { readShipment } from "./input";
import { inventoryAt, snapshotInventory } from "./queries";

function readLines(db: PostgresJsDatabase, id: string) {
  return db.select().from(shipmentLines).where(eq(shipmentLines.shipmentId, id)).orderBy(asc(shipmentLines.position));
}

function receiptOf(shipment: Pick<typeof shipments.$inferSelect, "arrivedAt" | "receiptTotalMinor" | "receiptNote">, lines: ShipmentReceipt["lines"]): ShipmentReceipt {
  const { arrivedAt, receiptTotalMinor, receiptNote } = shipment;
  return { arrivedAt: arrivedAt.toISOString(), receiptTotalMinor, receiptNote, lines };
}

export function shipmentRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Shipment database is unavailable." }, 503));

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    console.error("Shipment request failed", error);
    return c.json({ error: "Could not complete the shipment request." }, 500);
  });

  routes.get("/", async (c) => c.json(await db.select({
    id: shipments.id, arrivedAt: shipments.arrivedAt, savedAt: shipments.savedAt, revision: shipments.revision,
  }).from(shipments).orderBy(desc(shipments.arrivedAt), desc(shipments.savedAt), desc(shipments.id))));

  routes.get("/:id", async (c) => {
    const id = recordId(c.req.param("id"));
    const detail = await db.transaction(async (tx) => {
      const [shipment] = await tx.select({ ...getColumns(shipments), savedBy: accountName(shipments.accountId) }).from(shipments).where(eq(shipments.id, id));
      if (!shipment) throw new RequestError("Shipment not found.", 404);
      const lines = (await readLines(tx, id)).map((line) => ({ id: line.id, ...lineDetails(line) }));
      const audit = await tx.select({ ...getColumns(shipmentAudit), recordedBy: accountName(shipmentAudit.accountId, shipmentAudit.recordedBy) }).from(shipmentAudit).where(eq(shipmentAudit.shipmentId, id))
        .orderBy(desc(shipmentAudit.revision));
      const inventoryAtArrival = await inventoryAt(tx, [...new Set(lines.map((line) => line.productId))], shipment.arrivedAt);
      return { id, savedAt: shipment.savedAt, savedBy: shipment.savedBy, revision: shipment.revision, ...receiptOf(shipment, lines), audit, inventoryAtArrival };
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
    return c.json(detail);
  });

  const database = db;

  async function saveShipment(body: Record<string, unknown>, accountId: string | null, id?: string) {
    const { lines: submitted, ...header } = readShipment(body);
    const reason = id ? readText(body.reason, "Correction reason", 1000) : "Shipment entered";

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

      let previousReceipt: ShipmentReceipt | null = null;
      let revision = 1;
      if (id) {
        const [previous] = await tx.select().from(shipments).where(eq(shipments.id, id));
        if (!previous) throw new RequestError("Shipment not found.", 404);
        const now = Date.now();
        if (isOutsideCorrectionWindow(previous.arrivedAt, now)) {
          throw new RequestError("Shipments older than 30 days are read-only.", 409);
        }
        if (isOutsideCorrectionWindow(header.arrivedAt, now)) {
          throw new RequestError("Choose an arrival time within the last 30 days for this correction.", 409);
        }
        if (body.revision !== previous.revision) throw new RequestError("This shipment changed. Reload it and try again.", 409);
        previousReceipt = receiptOf(previous, previousLines.map((line) => ({ ...lineDetails(line), id: line.id })));
        revision = previous.revision + 1;
        const sameLineOrder = lines.every((line, position) => line.id === undefined || line.id === previousLines[position]?.id);
        const previousFacts = receiptOf(previous, previousLines.map(lineDetails));
        if (sameLineOrder && JSON.stringify(previousFacts) === JSON.stringify(receiptOf({ ...previous, ...header }, lines.map(lineDetails)))) {
          throw new RequestError("Change at least one shipment field.");
        }
      }

      const from = previousReceipt && new Date(previousReceipt.arrivedAt) < header.arrivedAt
        ? new Date(previousReceipt.arrivedAt) : header.arrivedAt;
      const previousInventory = await snapshotInventory(tx, productIds, from);
      const reportsBefore = await pendingReportStock(tx, productIds);
      const [shipment] = id
        ? await tx.update(shipments).set({ ...header, revision }).where(eq(shipments.id, id)).returning()
        : await tx.insert(shipments).values({ ...header, returnedPantMinor: 0, accountId }).returning();
      if (!shipment) throw new Error("Shipment save returned no record.");

      await saveLines(tx, shipment, previousLines, lines, byId, reason, accountId);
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
      await tx.insert(shipmentAudit).values({ shipmentId: shipment.id, revision, previousReceipt, previousInventory, reason, accountId });
      return { id: shipment.id };
    });
  }

  routes.post("/", async (c) => c.json(await saveShipment(await readBody(c), c.get("viewer").accountId), 201));
  routes.post("/:id/corrections", async (c) => c.json(
    await saveShipment(await readBody(c), c.get("viewer").accountId, recordId(c.req.param("id"))), 201,
  ));

  return routes;
}
