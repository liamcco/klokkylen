import { getColumns, and, asc, desc, eq, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono, type Context } from "hono";
import { auditActorName } from "../auth/audit-actor-name";
import type { ViewerEnv } from "../auth/viewer";
import { catalogueTags } from "../catalogue/queries";
import { maxLiquorBottlesPerEntry, type LiquorBottle } from "@klokkylen/contracts/liquor";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { liquorBottleHistory, liquorBottles, liquorOpeningStock, products } from "../db/schema";
import { RequestError, readBody, readEventTime, readText, recordId } from "../http-input";
import { withInventoryTransaction } from "../inventory/transaction";
import { InventoryOperationConflict, inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { serializeBottleHistory } from "./storage";
import { updateBottle, type Bottle } from "./bottles";

function wholeNumber(value: unknown, max: number, label: string) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) {
    throw new RequestError(`Enter ${label} from 0 to ${max}.`);
  }
  return value;
}

function readCost(value: unknown) {
  return value == null ? null : wholeNumber(value, maxStockQuantity, "a cost in öre");
}

async function requireLiquor(db: PostgresJsDatabase, productId: string) {
  const [product] = await db.select({ id: products.id }).from(products)
    .where(and(eq(products.id, productId), eq(products.kind, "liquor")));
  if (!product) throw new RequestError("Liquor product not found.", 404);
}

async function inventoryTime(db: PostgresJsDatabase) {
  const [clock] = await db.execute<{ milliseconds: number }>(
    sql`select (extract(epoch from clock_timestamp()) * 1000)::double precision as milliseconds`,
  );
  return new Date(clock!.milliseconds);
}

function emptyingTime(bottle: Bottle, time: Date, now: Date) {
  if (time < (bottle.openedAt ?? bottle.arrivedAt) || time > now) {
    throw new RequestError(bottle.openedAt
      ? "Emptied at must be between opening and now." : "Emptied at must be between arrival and now.");
  }
  return time;
}

export function liquorRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Liquor database is unavailable." }, 503));

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError((error, c) => {
    if (error instanceof InventoryOperationConflict) return c.json({ code: error.code, error: error.message }, 409);
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    console.error("Liquor request failed", error);
    return c.json({ error: "Could not complete the liquor request." }, 500);
  });

  const present = and(isNull(liquorBottles.removedAt), isNull(liquorBottles.emptiedAt));
  routes.get("/", async (c) => c.json(await db.select({
    id: products.id,
    name: products.name,
    imageUrl: products.imageUrl,
    tags: catalogueTags,
    hasOpeningStock: sql<boolean>`${liquorOpeningStock.productId} is not null`,
    hasBottleHistory: sql<boolean>`exists (
      select 1 from ${liquorBottles} as recorded_bottle where recorded_bottle.product_id = ${products.id}
    )`,
    hasPastStock: sql<boolean>`exists (
      select 1 from ${liquorBottles} as recorded_bottle
      where recorded_bottle.product_id = ${products.id}
        and recorded_bottle.arrived_at <= now()
        and recorded_bottle.removed_at is null
    )`,
    opened: sql<number>`count(${liquorBottles.openedAt})`.mapWith(Number),
    unopened: sql<number>`count(${liquorBottles.id}) - count(${liquorBottles.openedAt})`.mapWith(Number),
  }).from(products)
    .leftJoin(liquorOpeningStock, eq(liquorOpeningStock.productId, products.id))
    .leftJoin(liquorBottles, and(eq(liquorBottles.productId, products.id), present, lte(liquorBottles.arrivedAt, sql`now()`)))
    .where(eq(products.kind, "liquor"))
    .groupBy(products.id, liquorOpeningStock.productId)
    .orderBy(asc(sql`lower(${products.name})`), asc(products.id))));

  routes.get("/:productId", async (c) => {
    const productId = recordId(c.req.param("productId"));
    const detail = await db.transaction(async (tx) => {
      await requireLiquor(tx, productId);
      const rows = await tx.select({ ...getColumns(liquorBottles), recordedBy: auditActorName(liquorBottles.actorName) }).from(liquorBottles).where(eq(liquorBottles.productId, productId))
        .orderBy(asc(liquorBottles.arrivedAt), asc(liquorBottles.id));
      const history = await tx.select({ entry: { ...getColumns(liquorBottleHistory), recordedBy: auditActorName(liquorBottleHistory.actorName, liquorBottleHistory.recordedBy) } }).from(liquorBottleHistory)
        .innerJoin(liquorBottles, eq(liquorBottles.id, liquorBottleHistory.bottleId))
        .where(eq(liquorBottles.productId, productId)).orderBy(desc(liquorBottleHistory.revision));
      const byBottle = new Map<string, LiquorBottle["history"]>();
      for (const { entry: { bottleId, ...entry } } of history) {
        const entries = byBottle.get(bottleId) ?? [];
        entries.push(serializeBottleHistory(entry));
        byBottle.set(bottleId, entries);
      }
      const [opening] = await tx.select({ recordedAt: liquorOpeningStock.recordedAt, recordedBy: auditActorName(liquorOpeningStock.actorName) })
        .from(liquorOpeningStock).where(eq(liquorOpeningStock.productId, productId));
      return {
        opening: opening ?? null,
        bottles: rows.map(({ productId: _productId, actorName: _actorName, ...bottle }) => ({ ...bottle, history: byBottle.get(bottle.id) ?? [] })),
      };
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
    return c.json(detail);
  });

  const recordBottles = async (c: Context<ViewerEnv, "/:productId/opening-stock" | "/:productId/stock-count">, opening: boolean) => {
    const productId = recordId(c.req.param("productId"));
    const body = await readBody(c);
    const opened = wholeNumber(body.opened, maxLiquorBottlesPerEntry, "an opened quantity");
    const unopened = wholeNumber(body.unopened, maxLiquorBottlesPerEntry, "an unopened quantity");
    const quantity = opened + unopened;
    if (quantity > maxLiquorBottlesPerEntry) {
      throw new RequestError(`Enter up to ${maxLiquorBottlesPerEntry} bottles.`);
    }
    if (!opening && quantity === 0) throw new RequestError("Ange minst en flaska du hittade.");

    const defaultCost = readCost(body.costMinor);
    const { costsMinor } = body;
    if (costsMinor !== undefined && (!Array.isArray(costsMinor) || costsMinor.length !== quantity)) {
      throw new RequestError("Enter a purchase cost or leave it unknown for each bottle.");
    }
    const costs = Array.isArray(costsMinor) ? costsMinor.map(readCost) : Array<number | null>(quantity).fill(defaultCost);

    const accountId = c.get("viewer").accountId;
    await withInventoryTransaction(db, async (tx) => {
      await requireLiquor(tx, productId);
      const recordedAt = await inventoryTime(tx);
      const [bottle] = await tx.select({ id: liquorBottles.id }).from(liquorBottles)
        .where(and(eq(liquorBottles.productId, productId),
          opening ? undefined : and(present, lte(liquorBottles.arrivedAt, recordedAt)))).limit(1);
      if (bottle) {
        throw new RequestError(opening
          ? "Flaskor har redan registrerats för den här spritprodukten."
          : "Lagersaldot har ändrats. Stäng och skanna igen.", 409);
      }

      if (opening) {
        const [entry] = await tx.insert(liquorOpeningStock).values({ productId, accountId, recordedAt })
          .onConflictDoNothing().returning({ productId: liquorOpeningStock.productId });
        if (!entry) throw new RequestError("Opening stock has already been recorded for this liquor.", 409);
      }
      if (costs.length) {
        const origin: Bottle["origin"] = opening ? "opening-stock" : "stock-count";
        await tx.insert(liquorBottles).values(costs.map((costMinor, index) => ({
          productId, accountId, origin, arrivedAt: recordedAt, openedAt: index < opened ? recordedAt : null, costMinor,
        })));
      }
    });
    return c.json({ id: productId }, 201);
  };

  routes.post("/:productId/opening-stock", (c) => recordBottles(c, true));
  routes.post("/:productId/stock-count", (c) => recordBottles(c, false));

  routes.post("/:productId/actions", async (c) => {
    const productId = recordId(c.req.param("productId"));
    const { action, emptiedAt } = await readBody(c);
    if (action !== "open" && action !== "empty") throw new RequestError("Choose Open or Empty.");
    const requestedAt = action === "empty" && emptiedAt !== undefined ? readEventTime(emptiedAt, "emptying time") : undefined;
    const { accountId } = c.get("viewer");
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "liquor-action", { productId, action, requestedAt });
    const result = await withInventoryOperation(db, operation, async (tx) => {
      await requireLiquor(tx, productId);
      const now = await inventoryTime(tx);
      const at = requestedAt ?? now;
      if (at > now) throw new RequestError("Emptied at cannot be in the future.");
      const [bottle] = await tx.select().from(liquorBottles).where(and(
        eq(liquorBottles.productId, productId), present, lte(liquorBottles.arrivedAt, at),
        action === "open" ? isNull(liquorBottles.openedAt) : or(isNull(liquorBottles.openedAt), lte(liquorBottles.openedAt, at)),
      )).orderBy(desc(isNotNull(liquorBottles.openedAt)), asc(liquorBottles.arrivedAt), asc(liquorBottles.id)).limit(1);
      if (!bottle) throw new RequestError(action === "open" ? "No unopened bottles are available." : "No bottles are available at that time.", 409);
      const changes = action === "open" ? { openedAt: now } : { emptiedAt: at };
      await updateBottle(tx, bottle, changes, action, accountId);
      return { id: bottle.id };
    });
    return c.json(result, 201);
  });

  routes.post("/bottles/:id/corrections", async (c) => {
    const id = recordId(c.req.param("id"));
    const body = await readBody(c);
    const reason = readText(body.reason, "Correction reason", 1000);
    await withInventoryTransaction(db, async (tx) => {
      const [bottle] = await tx.select().from(liquorBottles).where(and(eq(liquorBottles.id, id), isNull(liquorBottles.removedAt)));
      if (!bottle) throw new RequestError("Bottle not found.", 404);
      if (bottle.revision !== body.revision) throw new RequestError("This bottle changed. Reload it and try again.", 409);
      switch (body.action) {
        case "reverse-opening":
          if (!bottle.openedAt) throw new RequestError("Choose a bottle with an opening to reverse.", 409);
          await updateBottle(tx, bottle, { openedAt: null }, body.action, c.get("viewer").accountId, reason);
          break;
        case "correct-emptying": {
          if (!bottle.emptiedAt) throw new RequestError("Choose an emptied bottle.", 409);
          const emptiedAt = emptyingTime(bottle, readEventTime(body.emptiedAt, "emptying time"), await inventoryTime(tx));
          if (emptiedAt.valueOf() === bottle.emptiedAt.valueOf()) throw new RequestError("Change the emptying time.");
          await updateBottle(tx, bottle, { emptiedAt }, body.action, c.get("viewer").accountId, reason);
          break;
        }
        case "restore":
          if (!bottle.emptiedAt) throw new RequestError("Choose an emptied bottle.", 409);
          await updateBottle(tx, bottle, { emptiedAt: null }, body.action, c.get("viewer").accountId, reason);
          break;
        case "set-cost": {
          if (bottle.stockPurchaseId) throw new RequestError("Correct a stock purchase bottle's cost on its stock purchase.");
          if (body.costMinor === undefined) throw new RequestError("Enter a purchase cost or mark it unknown.");
          const costMinor = readCost(body.costMinor);
          if (costMinor === bottle.costMinor) throw new RequestError("Change the purchase cost.");
          await updateBottle(tx, bottle, { costMinor }, body.action, c.get("viewer").accountId, reason);
          break;
        }
        default:
          throw new RequestError("Choose a bottle correction.");
      }
    });
    return c.json({ id }, 201);
  });

  return routes;
}
