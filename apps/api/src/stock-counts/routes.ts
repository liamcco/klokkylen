import { and, asc, desc, eq, getColumns, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { accountName } from "../auth/account-name";
import type { ViewerEnv } from "../auth/viewer";
import { isOutsideCorrectionWindow } from "../../../../shared/corrections";
import { emptyReports, products, stockCountCorrections, stockCountItems, stockCounts } from "../db/schema";
import { RequestError, readBody, readEventTime, readText, recordId } from "../http-input";
import { readCountItems, readCountedAt, readObservation, readOpeningUnitCost } from "./input";
import { lockInventory } from "../liquor/bottles";
import { clearPendingReports } from "../reports/reports";
import { saveStockCount } from "./save";
import { stockAt, unitsArrived } from "../stock-purchases/queries";
import { countChronology, latestCountFirst } from "./queries";

export function stockCountRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Stock database is unavailable." }, 503));

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    console.error("Stock count request failed", error);
    return c.json({ error: "Could not complete the stock count request." }, 500);
  });

  routes.get("/", async (c) => c.json(await db.select().from(stockCounts).orderBy(...latestCountFirst)));

  routes.post("/", async (c) => {
    const body = await readBody(c);
    const countedAt = readCountedAt(body.countedAt);
    const items = readCountItems(body.items);
    const count = await db.transaction(async (tx) => {
      await lockInventory(tx);
      const count = await saveStockCount(tx, items, c.get("viewer").accountId, countedAt);
      await clearPendingReports(tx, items.map(({ productId }) => productId), countedAt);
      return count;
    });
    return c.json(count, 201);
  });

  routes.get("/zero-check", async (c) => {
    const countedAt = readEventTime(c.req.query("countedAt"), "counted-at time");
    return c.json(await db.select({
      id: products.id,
      name: products.name,
      active: products.active,
      expectedStock: stockAt(sql`"products"."id"`, sql`${countedAt.toISOString()}::timestamptz`, true),
    }).from(products)
      .where(eq(products.kind, "unit"))
      .orderBy(asc(sql`lower(${products.name})`), asc(products.id)));
  });

  routes.get("/:id", async (c) => {
    const id = recordId(c.req.param("id"));
    const priorCount = alias(stockCounts, "prior_count");
    const priorItem = alias(stockCountItems, "prior_item");
    const costItem = alias(stockCountItems, "cost_item");
    const costCount = db.select({ id: costItem.countId }).from(costItem)
      .where(and(eq(costItem.productId, stockCountItems.productId), isNotNull(costItem.openingUnitCostMinor)));
    const earlier = countChronology(priorCount);
    const closing = countChronology(stockCounts);
    const previous = db.select({ countedAt: priorCount.countedAt, quantity: priorItem.quantity })
      .from(priorItem)
      .innerJoin(priorCount, eq(priorItem.countId, priorCount.id))
      .where(and(eq(priorItem.productId, stockCountItems.productId), sql`
        (${sql.join(earlier, sql`, `)}) < (${sql.join(closing, sql`, `)})
      `))
      .orderBy(...earlier.map(desc))
      .limit(1)
      .as("previous");

    const rows = await db.select({
      count: getColumns(stockCounts),
      savedBy: accountName(stockCounts.accountId),
      report: {
        id: emptyReports.id,
        reportedAt: emptyReports.reportedAt,
        reportedBy: accountName(emptyReports.reporterId),
        decision: emptyReports.decision,
      },
      item: {
        productId: stockCountItems.productId,
        productName: products.name,
        quantity: stockCountItems.quantity,
        openingUnitCostMinor: stockCountItems.openingUnitCostMinor,
        openingCostCountId: sql<string | null>`(${costCount})`,
        note: stockCountItems.note,
        revision: stockCountItems.revision,
        unitsArrived: unitsArrived(stockCountItems.productId, previous.countedAt, stockCounts.countedAt),
      },
      previous: { countedAt: previous.countedAt, quantity: previous.quantity },
      correction: {
        revision: stockCountCorrections.revision,
        previousQuantity: stockCountCorrections.previousQuantity,
        previousOpeningUnitCostMinor: stockCountCorrections.previousOpeningUnitCostMinor,
        previousNote: stockCountCorrections.previousNote,
        reason: stockCountCorrections.reason,
        correctedBy: accountName(stockCountCorrections.accountId, stockCountCorrections.correctedBy),
        correctedAt: stockCountCorrections.correctedAt,
      },
    }).from(stockCounts)
      .innerJoin(stockCountItems, eq(stockCountItems.countId, stockCounts.id))
      .innerJoin(products, eq(products.id, stockCountItems.productId))
      .leftJoinLateral(previous, sql`true`)
      .leftJoin(emptyReports, eq(emptyReports.countId, stockCounts.id))
      .leftJoin(stockCountCorrections, and(
        eq(stockCountCorrections.countId, stockCountItems.countId),
        eq(stockCountCorrections.productId, stockCountItems.productId),
      ))
      .where(eq(stockCounts.id, id))
      .orderBy(asc(sql`lower(${products.name})`), asc(products.id), desc(stockCountCorrections.revision));

    const first = rows[0];
    if (!first) throw new RequestError("Stock count not found.", 404);

    type Row = (typeof rows)[number];
    const items = new Map<string, Omit<Row["item"], "unitsArrived"> & {
      previousCountedAt: Date | null;
      expectedQuantity: number | null;
      inferredSales: number;
      stockAdjustment: number;
      corrections: NonNullable<Row["correction"]>[];
    }>();
    for (const { item, previous, correction } of rows) {
      const { unitsArrived: units, ...observation } = item;
      const expectedQuantity = previous || units > 0 ? (previous?.quantity ?? 0) + units : null;
      const difference = expectedQuantity === null ? 0 : item.quantity - expectedQuantity;
      const detail = items.get(item.productId) ?? {
        ...observation,
        previousCountedAt: previous?.countedAt ?? null,
        expectedQuantity,
        inferredSales: Math.max(0, -difference),
        stockAdjustment: Math.max(0, difference),
        corrections: [],
      };
      if (correction) detail.corrections.push(correction);
      items.set(item.productId, detail);
    }
    return c.json({ ...first.count, savedBy: first.savedBy, report: first.report, items: [...items.values()] });
  });

  routes.post("/:id/items/:productId/corrections", async (c) => {
    const countId = recordId(c.req.param("id"));
    const productId = recordId(c.req.param("productId"));
    const body = await readBody(c);
    const observation = readObservation(body);
    const submittedCost = readOpeningUnitCost(body.openingUnitCostMinor);
    const reason = body.reason == null ? null : readText(body.reason, "Correction reason", 1000);
    await db.transaction(async (tx) => {
      if (submittedCost !== undefined) {
        await tx.select({ id: products.id }).from(products).where(eq(products.id, productId)).for("update");
      }
      const target = and(eq(stockCountItems.countId, countId), eq(stockCountItems.productId, productId));
      const [previous] = await tx.select().from(stockCountItems).where(target).for("update");
      if (!previous) throw new RequestError("Counted drink not found.", 404);
      const [count] = await tx.select({ countedAt: stockCounts.countedAt }).from(stockCounts).where(eq(stockCounts.id, countId));
      if (!count) throw new RequestError("Stock count not found.", 404);
      if (isOutsideCorrectionWindow(count.countedAt)) {
        throw new RequestError("Stock counts older than 30 days are read-only.", 409);
      }
      if (previous.revision !== body.revision) {
        throw new RequestError("This count changed. Reload it and try again.", 409);
      }
      const openingUnitCostMinor = submittedCost === undefined ? previous.openingUnitCostMinor : submittedCost;
      if (openingUnitCostMinor !== null && previous.openingUnitCostMinor === null) {
        const [first] = await tx.select({ id: stockCounts.id }).from(stockCounts)
          .innerJoin(stockCountItems, eq(stockCountItems.countId, stockCounts.id))
          .where(eq(stockCountItems.productId, productId))
          .orderBy(...countChronology(stockCounts).map(asc)).limit(1);
        if (first?.id !== countId) throw new RequestError("Record an opening unit cost on the first stock count for this drink.");
        const [existingCost] = await tx.select({ id: stockCountItems.countId }).from(stockCountItems)
          .where(and(eq(stockCountItems.productId, productId), isNotNull(stockCountItems.openingUnitCostMinor)));
        if (existingCost) throw new RequestError("This drink already has an opening unit cost on another stock count.", 409);
      }
      const note = body.note === undefined ? previous.note : observation.note;
      if (observation.quantity === previous.quantity && note === previous.note &&
          openingUnitCostMinor === previous.openingUnitCostMinor) {
        throw new RequestError("Change the quantity, note, or opening unit cost.");
      }
      await tx.insert(stockCountCorrections).values({
        countId,
        productId,
        revision: previous.revision,
        previousQuantity: previous.quantity,
        previousOpeningUnitCostMinor: previous.openingUnitCostMinor,
        previousNote: previous.note,
        reason,
        accountId: c.get("viewer").accountId,
      });
      await tx.update(stockCountItems).set({
        quantity: observation.quantity, note, openingUnitCostMinor, revision: previous.revision + 1,
      }).where(target);
    });
    return c.json({ id: countId }, 201);
  });

  return routes;
}
