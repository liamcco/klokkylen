import { afterAll, expect, test } from "bun:test";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";
import { correctStockCount, saveStockCount } from "./save";
import type { FridgeDrink, ProductList } from "@klokkylen/contracts/catalogue";
import type { StockCount, StockCountSummary, ZeroCheckDrink } from "@klokkylen/contracts/stock-counts";

const databaseUrl = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl) : undefined;
const app = createApp(client, signedInAsAdmin);
const integrationTest = test.skipIf(!client);
afterAll(async () => client?.end());

function request(path: string, method = "GET", body?: unknown, key?: string) {
  return app.request("/api" + path, {
    method,
    headers: { "Content-Type": "application/json", ...(key && { "Idempotency-Key": key }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function register(kind: "unit" | "liquor" = "unit", prefix = "Count drink") {
  const name = prefix + " " + crypto.randomUUID();
  const response = await request("/products", "POST", {
    name,
    kind,
    container: "bottle",
    shelf: kind === "unit" ? "beer" : null,
    barcodes: [],
    initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
  });
  expect(response.status).toBe(201);
  const { id } = await response.json() as { id: string };
  return { id, name };
}

async function saveCount(items: { productId: string; quantity: number; note?: string }[], countedAt?: string) {
  const response = await request("/stock-counts", "POST", { items, countedAt });
  expect(response.status).toBe(201);
  return response.json() as Promise<StockCountSummary>;
}

async function countDetails(id: string) {
  const response = await request("/stock-counts/" + id);
  expect(response.status).toBe(200);
  return response.json() as Promise<StockCount>;
}

function correctionPath(countId: string, productId: string) {
  return `/stock-counts/${countId}/items/${productId}/corrections`;
}

integrationTest("zero check distinguishes known zero from stock that was untracked at the count time", async () => {
  const observed = await register();
  const untracked = await register();
  const firstCountAt = "2026-01-02T16:00:00.000Z";
  await saveCount([{ productId: observed.id, quantity: 0 }], firstCountAt);

  const stockAt = async (countedAt: string) => {
    const query = new URLSearchParams({ countedAt });
    const response = await request("/stock-counts/zero-check?" + query);
    expect(response.status).toBe(200);
    const drinks = await response.json() as ZeroCheckDrink[];
    return [observed.id, untracked.id].map((id) => drinks.find((drink) => drink.id === id)?.expectedStock);
  };

  expect(await stockAt("2026-01-01T16:00:00.000Z")).toEqual([null, null]);
  expect(await stockAt(firstCountAt)).toEqual([0, null]);
});

integrationTest("reconciles partial and backdated counts using each drink's own last observation", async () => {
  const beer = await register();
  const cider = await register();
  const openingAt = "2026-01-01T16:00:00.000Z";
  const middleAt = "2026-01-02T16:30:00.000Z";
  const closingAt = "2026-01-03T16:00:00.000Z";
  const opening = await saveCount([{ productId: beer.id, quantity: 8 }, { productId: cider.id, quantity: 0 }], openingAt);
  expect(opening.countedAt).toBe(openingAt);
  expect(Date.parse(opening.savedAt)).toBeGreaterThan(Date.parse(opening.countedAt));
  expect((await countDetails(opening.id)).items).toEqual(expect.arrayContaining([
    expect.objectContaining({ productId: beer.id, quantity: 8, previousCountedAt: null, expectedQuantity: null, inferredSales: 0 }),
    expect.objectContaining({ productId: cider.id, quantity: 0, previousCountedAt: null, stockAdjustment: 0 }),
  ]));

  const closing = await saveCount([
    { productId: beer.id, quantity: 1 },
    { productId: cider.id, quantity: 4, note: "Found in reserve" },
  ], closingAt);
  expect((await countDetails(closing.id)).items).toEqual(expect.arrayContaining([
    expect.objectContaining({ productId: beer.id, previousCountedAt: openingAt, expectedQuantity: 8, inferredSales: 7 }),
  ]));

  const middle = await saveCount([{ productId: beer.id, quantity: 3 }], "2026-01-02T17:30:00+01:00");
  expect((await countDetails(middle.id)).items).toMatchObject([{ productId: beer.id, inferredSales: 5 }]);
  expect((await countDetails(closing.id)).items).toEqual(expect.arrayContaining([
    expect.objectContaining({ productId: beer.id, previousCountedAt: middleAt, expectedQuantity: 3, inferredSales: 2, stockAdjustment: 0 }),
    expect.objectContaining({
      productId: cider.id, previousCountedAt: openingAt, expectedQuantity: 0,
      inferredSales: 0, stockAdjustment: 4, note: "Found in reserve",
    }),
  ]));
});

integrationTest("audits corrections and recalculates inferred sales and member availability", async () => {
  const drink = await register();
  const now = Date.now();
  const opening = await saveCount([{ productId: drink.id, quantity: 10, note: "First tally" }], new Date(now - 2 * 86_400_000).toISOString());
  const closing = await saveCount([{ productId: drink.id, quantity: 3 }], new Date(now - 86_400_000).toISOString());
  const path = correctionPath(opening.id, drink.id);
  const correction = { quantity: 6, note: "Rechecked tally", revision: 1, reason: "Duplicate tray" };
  expect((await request(path, "POST", { ...correction, reason: " " })).status).toBe(400);
  const concurrent = await Promise.all([request(path, "POST", correction), request(path, "POST", correction)]);
  expect(concurrent.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect((await countDetails(opening.id)).items).toMatchObject([{
    quantity: 6,
    note: "Rechecked tally",
    revision: 2,
    corrections: [{
      revision: 1, previousQuantity: 10, previousNote: "First tally",
      reason: "Duplicate tray", correctedBy: null, correctedAt: expect.any(String),
    }],
  }]);
  expect((await countDetails(closing.id)).items).toMatchObject([{ quantity: 3, expectedQuantity: 6, inferredSales: 3 }]);

  const search = await request("/products?q=" + encodeURIComponent(drink.name));
  expect(await search.json() as ProductList).toMatchObject({ products: [{ id: drink.id, expectedStock: 3 }] });
  expect((await request(`/products/${drink.id}/status`, "PATCH", { active: false })).status).toBe(200);
  const fridge = async () => (await (await request("/products/fridge")).json() as FridgeDrink[])
    .find(({ id }) => id === drink.id);
  expect(await fridge()).toMatchObject({ availability: "Low stock" });

  const closingPath = correctionPath(closing.id, drink.id);
  expect((await request(closingPath, "POST", { quantity: 4, revision: 1 })).status).toBe(201);
  expect((await request(path, "POST", { quantity: 5, revision: 2 })).status).toBe(201);
  expect((await countDetails(opening.id)).items).toMatchObject([{
    quantity: 5, note: "Rechecked tally", corrections: [{ reason: null }, { reason: "Duplicate tray" }],
  }]);
  expect(await fridge()).toMatchObject({ availability: "In stock" });
  expect((await request(closingPath, "POST", { quantity: 0, revision: 2, reason: "Corrected tally" })).status).toBe(201);
  expect(await fridge()).toBeUndefined();
  expect((await request(`/products/${drink.id}/status`, "PATCH", { active: true })).status).toBe(200);
  expect(await fridge()).toMatchObject({ availability: "Sold out" });
});

integrationTest("keeps stock counts older than 30 days readable and rejects corrections", async () => {
  const drink = await register();
  const countedAt = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const count = await saveCount([{ productId: drink.id, quantity: 3 }], countedAt);
  const response = await request(correctionPath(count.id, drink.id), "POST", {
    quantity: 4, revision: 1, reason: "Updated count",
  });
  expect(response.status).toBe(409);
  expect((await countDetails(count.id)).items).toMatchObject([{ quantity: 3, revision: 1, corrections: [] }]);
});

integrationTest("validates counts atomically and defaults counted-at time to the save time", async () => {
  const drink = await register();
  const liquor = await register("liquor");
  const item = { productId: drink.id, quantity: 0 };
  for (const count of [
    { items: [] },
    { items: [item, item] },
    { items: [{ ...item, quantity: -1 }] },
    { items: [{ ...item, quantity: 1.5 }] },
    { items: [{ ...item, quantity: null }] },
    { items: [item, { productId: liquor.id, quantity: 1 }] },
    { items: [item, { productId: crypto.randomUUID(), quantity: 1 }] },
    { items: [item], countedAt: "2026-02-31T09:00:00Z" },
  ]) {
    expect((await request("/stock-counts", "POST", count)).status).toBe(400);
  }

  const saved = await saveCount([item]);
  expect(saved.countedAt).toBe(saved.savedAt);
  expect((await countDetails(saved.id)).items).toMatchObject([{ quantity: 0, expectedQuantity: null }]);
  expect(await (await request("/stock-counts")).json()).toContainEqual({ ...saved, fromReport: false });
});

integrationTest("orders counts with the same effective time and reconciles the later save against the first", async () => {
  const drink = await register();
  const countedAt = "2026-01-05T12:00:00.000Z";
  const first = await saveCount([{ productId: drink.id, quantity: 7 }], countedAt);
  const second = await saveCount([{ productId: drink.id, quantity: 2 }], "2026-01-05T13:00:00+01:00");
  expect(second.countedAt).toBe(first.countedAt);
  expect((await countDetails(second.id)).items).toMatchObject([{ expectedQuantity: 7, inferredSales: 5 }]);
  const list = await (await request("/stock-counts")).json() as StockCountSummary[];
  expect(list.filter(({ id }) => id === first.id || id === second.id).map(({ id }) => id)).toEqual([second.id, first.id]);
  const zeroCheck = await (await request("/stock-counts/zero-check?" + new URLSearchParams({ countedAt }))).json() as ZeroCheckDrink[];
  expect(zeroCheck.find(({ id }) => id === drink.id)?.expectedStock).toBe(2);
});

integrationTest("a stock count retry returns the saved record and a fresh key records a new count", async () => {
  const drink = await register();
  const body = { countedAt: new Date().toISOString(), items: [{ productId: drink.id, quantity: 2, note: "Retry fixture" }] };
  const key = crypto.randomUUID();
  const first = await request("/stock-counts", "POST", body, key);
  const retry = await request("/stock-counts", "POST", body, key);
  expect([first.status, retry.status]).toEqual([201, 201]);
  const saved = await first.json() as StockCountSummary;
  expect(await retry.json()).toEqual(saved);
  const deliberate = await request("/stock-counts", "POST", body, crypto.randomUUID());
  expect(deliberate.status).toBe(201);
  const second = await deliberate.json() as StockCountSummary;
  expect(second.id).not.toBe(saved.id);
  const list = await (await request("/stock-counts")).json() as StockCountSummary[];
  const candidates = list.filter(({ countedAt }) => countedAt === body.countedAt);
  const matches = (await Promise.all(candidates.map(({ id }) => countDetails(id))))
    .filter(({ items }) => items.some(({ productId }) => productId === drink.id));
  expect(matches).toHaveLength(2);
  expect(matches.map(({ id }) => id)).toContain(second.id);
});

integrationTest("a client clock ahead of PostgreSQL saves a future count which does not yet affect current stock", async () => {
  const drink = await register();
  await saveCount([{ productId: drink.id, quantity: 9 }], "2026-01-04T12:00:00Z");
  const ahead = await saveCount([{ productId: drink.id, quantity: 4 }], new Date(Date.now() + 60 * 60_000).toISOString());
  expect(Date.parse(ahead.countedAt)).toBeGreaterThan(Date.parse(ahead.savedAt));
  expect((await countDetails(ahead.id)).items).toMatchObject([{ quantity: 4 }]);
  const current = await request("/products?q=" + encodeURIComponent(drink.name));
  expect(await current.json()).toMatchObject({ products: [{ id: drink.id, expectedStock: 9 }] });
});

integrationTest("a direct stock count command uses the same correction and audit rules as HTTP", async () => {
  const db = drizzle({ client: client! });
  const drink = await register();
  const count = await saveStockCount(db, [{ productId: drink.id, quantity: 7, note: null }], null);
  const correction = { countId: count.id, productId: drink.id, revision: 1, quantity: 3, reason: null, accountId: null };
  expect(await correctStockCount(db, correction)).toEqual({ id: count.id });
  expect(await correctStockCount(db, correction).catch((error: unknown) => error)).toMatchObject({ code: "STALE_REVISION" });
  expect((await countDetails(count.id)).items).toMatchObject([{
    quantity: 3, revision: 2, corrections: [{ previousQuantity: 7, reason: null }],
  }]);
});
