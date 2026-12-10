import { afterAll, expect, setSystemTime, test } from "bun:test";
import postgres from "postgres";
import type { StockCount } from "@klokkylen/contracts/stock-counts";
import type { InventoryValuation } from "@klokkylen/contracts/valuation";
import type { LiquorProductDetail } from "@klokkylen/contracts/liquor";
import type { InventoryHistory } from "@klokkylen/contracts/history";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const app = createApp(client, signedInAsAdmin);
const integrationTest = test.skipIf(!client);
afterAll(async () => client?.end());

async function post(path: string, body: object) {
  const response = await app.request("/api" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}

/** Buys liquor bottles on an Inköp, each at its share of the line amount. */
function buyBottles(productId: string, effectiveAt: string, count: number, netAmountMinor: number) {
  return post("/stock-purchases", {
    effectiveAt, lines: [{ productId, quantity: count, netAmountMinor }], backdatingReason: "Valuation test history",
  });
}

async function bottlesOf(productId: string) {
  const response = await app.request(`/api/liquor/${productId}`);
  expect(response.status).toBe(200);
  return (await response.json() as LiquorProductDetail).bottles;
}

async function emptyBottle(productId: string, effectiveAt: string) {
  const bottle = (await bottlesOf(productId)).find(({ status }) => status !== "empty");
  return post(`/liquor/bottles/${bottle!.id}/emptying`, { effectiveAt });
}

function register(amountMinor: number, kind: "unit" | "liquor" = "unit") {
  return post("/products", {
    name: "Valuation test " + crypto.randomUUID(), kind, barcodes: [],
    ...(kind === "unit" ? { container: "can", shelf: "beer" } : { volumeMl: 700, alcoholByVolume: 40 }),
    ...(kind === "unit" && { initialPrice: { amountMinor, effectiveDate: "2001-01-01" } }),
  });
}

async function valuation(at?: string): Promise<InventoryValuation> {
  const response = await app.request(at ? `/api/valuation?${new URLSearchParams({ at })}` : "/api/valuation");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return response.json();
}

test("valuation reports an unavailable stock database", async () => {
  const response = await createApp(undefined, signedInAsAdmin).request("/api/valuation");
  expect(response.status).toBe(503);
});

integrationTest("values past stock using net costs, and effective selling prices while excluding pant", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const midnight = Date.parse(today + "T00:00:00Z");
  const dateAt = (daysAgo: number, hour: number) => new Date(midnight - daysAgo * 86_400_000 + hour * 3_600_000).toISOString();
  const openingAt = dateAt(4, 12);
  const arrivedAt = dateAt(3, 12);
  const priceChangeAt = dateAt(3, 23);
  const emptyAt = dateAt(2, 12);
  const effectiveDate = emptyAt.slice(0, 10);
  const openingBaseline = await valuation(openingAt);
  const arrivalBaseline = await valuation(arrivedAt);
  const priceBaseline = await valuation(priceChangeAt);
  const emptyBaseline = await valuation(emptyAt);
  const drink = await register(300);
  const unknown = await register(200);
  const liquor = await register(9000, "liquor");
  const count = await post("/stock-counts", {
    countedAt: openingAt,
    items: [{ productId: drink, quantity: 4 }, { productId: unknown, quantity: 2 }],
  });
  await post(`/stock-counts/${count}/items/${drink}/corrections`, {
    quantity: 4, openingUnitCostMinor: 125, revision: 1, reason: "Found the opening receipt",
  });
  const opening = await valuation(openingAt);
  expect(opening).toMatchObject({
    at: openingAt,
    knownPurchaseValueMinor: openingBaseline.knownPurchaseValueMinor + 500,
    unknownCostUnits: openingBaseline.unknownCostUnits + 2,
    sellingValueMinor: openingBaseline.sellingValueMinor + 1600,
  });
  const kindChange = await app.request(`/api/products/${drink}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Valuation test", kind: "liquor", barcodes: [] }),
  });
  expect(kindChange.status).toBe(409);
  const pricesPath = `/products/${drink}/prices`;
  await post(pricesPath, { effectiveDate, amountMinor: 400 });
  await post("/stock-counts", {
    countedAt: emptyAt, items: [{ productId: drink, quantity: 5 }],
  });

  const lines = [
    { productId: drink, quantity: 2, unitsPerPack: 3, netAmountMinor: 601, pantPerCanMinor: 10 },
    { productId: drink, quantity: 2, netAmountMinor: 203, pantPerCanMinor: 10 },
  ];
  await post("/stock-purchases", { effectiveAt: arrivedAt, lines });
  await buyBottles(liquor, arrivedAt, 2, 15501);
  await emptyBottle(liquor, emptyAt);

  expect(await valuation(openingAt)).toEqual(opening);
  expect(await valuation(arrivedAt)).toMatchObject({
    knownPurchaseValueMinor: arrivalBaseline.knownPurchaseValueMinor + 16707,
    drinkPurchaseValueMinor: arrivalBaseline.drinkPurchaseValueMinor + 1206,
    liquorPurchaseValueMinor: arrivalBaseline.liquorPurchaseValueMinor + 15501,
    unknownCostUnits: arrivalBaseline.unknownCostUnits + 2,
    sellingValueMinor: arrivalBaseline.sellingValueMinor + 4000,
  });
  expect((await valuation(priceChangeAt)).sellingValueMinor).toBe(priceBaseline.sellingValueMinor + 5200);
  expect(await valuation(emptyAt)).toMatchObject({
    knownPurchaseValueMinor: emptyBaseline.knownPurchaseValueMinor + 8253,
    liquorPurchaseValueMinor: emptyBaseline.liquorPurchaseValueMinor + 7750.5,
    sellingValueMinor: emptyBaseline.sellingValueMinor + 2400,
  });

  // A price saved later for the same date replaces the earlier one.
  await post(pricesPath, { effectiveDate, amountMinor: 350 });
  expect((await valuation(priceChangeAt)).sellingValueMinor).toBe(priceBaseline.sellingValueMinor + 4600);
  expect((await valuation(arrivedAt)).sellingValueMinor).toBe(arrivalBaseline.sellingValueMinor + 4000);

  await post(`/stock-counts/${count}/items/${drink}/corrections`, {
    quantity: 4, openingUnitCostMinor: 0, revision: 2, reason: "Opening stock was donated",
  });
  expect(await valuation(openingAt)).toMatchObject({
    knownPurchaseValueMinor: openingBaseline.knownPurchaseValueMinor,
    unknownCostUnits: openingBaseline.unknownCostUnits + 2,
  });
  const details: StockCount = await (await app.request(`/api/stock-counts/${count}`)).json();
  expect(details.items.find(({ productId }) => productId === drink)?.corrections[0])
    .toMatchObject({ previousOpeningUnitCostMinor: 125, reason: "Opening stock was donated" });

  const earlierAt = dateAt(5, 12);
  const earlierBaseline = await valuation(earlierAt);
  const earlierCount = await post("/stock-counts", {
    countedAt: earlierAt, items: [{ productId: drink, quantity: 6 }],
  });
  const duplicateCost = await app.request(`/api/stock-counts/${earlierCount}/items/${drink}/corrections`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quantity: 6, openingUnitCostMinor: 500, revision: 1, reason: "Late first count" }),
  });
  expect(duplicateCost.status).toBe(409);
  expect(await valuation(earlierAt)).toMatchObject({
    knownPurchaseValueMinor: earlierBaseline.knownPurchaseValueMinor,
    unknownCostUnits: earlierBaseline.unknownCostUnits,
    sellingValueMinor: earlierBaseline.sellingValueMinor + 1800,
  });
});

integrationTest("values liquor bottles at their own cost whether opened or unopened", async () => {
  expect((await app.request("/api/valuation?at=2001-02-30T12:00:00Z")).status).toBe(400);
  const before = await valuation();
  const liquor = await register(9000, "liquor");
  await buyBottles(liquor, new Date(Date.now() - 120_000).toISOString(), 1, 10000);
  await buyBottles(liquor, new Date(Date.now() - 120_000).toISOString(), 1, 20000);
  const [first] = await bottlesOf(liquor);
  await post(`/liquor/bottles/${first!.id}/opening`, {});
  // Compare against PostgreSQL's inventory clock even when the app host is behind it.
  setSystemTime(Date.now() - 60_000);
  try {
    const after = await valuation();
    expect(after.knownPurchaseValueMinor).toBeCloseTo(before.knownPurchaseValueMinor + 30000, 6);
    expect(after).toMatchObject({
      drinkPurchaseValueMinor: before.drinkPurchaseValueMinor,
      liquorPurchaseValueMinor: before.liquorPurchaseValueMinor + 30000,
      unknownCostBottles: before.unknownCostBottles,
      sellingValueMinor: before.sellingValueMinor,
    });
  } finally {
    setSystemTime();
  }
});

// Inventory history values every event in the range, which takes seconds once the full suite has filled the database.
integrationTest("values cans and glass bottles together and estimates their profit separately from liquor", async () => {
  const now = Date.now();
  const daysAgo = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const openedAt = daysAgo(10);
  const closedAt = daysAgo(2);
  const priceDate = daysAgo(11).slice(0, 10);
  const recent = async () => {
    const response = await app.request("/api/history?range=7");
    expect(response.status).toBe(200);
    return await response.json() as InventoryHistory;
  };
  const baseline = await recent();
  const before = await valuation();
  const can = await register(500);
  const glassBottle = await post("/products", {
    name: "Value in glass " + crypto.randomUUID(), kind: "unit", shelf: "beer", container: "bottle", barcodes: [],
    initialPrice: { effectiveDate: priceDate, amountMinor: 1000 },
  });
  const liquor = await post("/products", {
    name: "Shot valuation " + crypto.randomUUID(), kind: "liquor", barcodes: [], volumeMl: 500, alcoholByVolume: 32,
  });
  const firstCount = await post("/stock-counts", {
    countedAt: openedAt,
    items: [{ productId: can, quantity: 5 }, { productId: glassBottle, quantity: 5 }],
  });
  for (const [productId, cost] of [[can, 200], [glassBottle, 100]] as const) {
    await post(`/stock-counts/${firstCount}/items/${productId}/corrections`, {
      quantity: 5, openingUnitCostMinor: cost, revision: 1, reason: "Enter opening cost",
    });
  }
  await post("/stock-counts", {
    countedAt: closedAt,
    items: [{ productId: can, quantity: 3 }, { productId: glassBottle, quantity: 3 }],
  });
  await buyBottles(liquor, openedAt, 2, 20000);
  await emptyBottle(liquor, closedAt);

  const after = await valuation();
  expect(after.inventory.drinks.purchaseValueMinor).toBeCloseTo(before.inventory.drinks.purchaseValueMinor + 900, 6);
  expect(after.inventory.drinks).toMatchObject({
    stockSize: before.inventory.drinks.stockSize + 6,
    sellingValueMinor: before.inventory.drinks.sellingValueMinor + 4500,
  });
  expect(after.inventory.liquor).toMatchObject({
    stockSize: before.inventory.liquor.stockSize + 10,
    purchaseValueMinor: before.inventory.liquor.purchaseValueMinor + 10000,
    sellingValueMinor: before.inventory.liquor.sellingValueMinor + 20000,
  });
  setSystemTime(Date.now() - 60_000);
  const history = await recent().finally(() => setSystemTime());
  expect(history.points.at(-1)?.inventory).toEqual(after.inventory);
  expect(history.estimatedProfit.drinks.amountMinor).toBe((baseline.estimatedProfit.drinks.amountMinor ?? 0) + 2400);
  const expectedLiquorProfit = {
    amountMinor: (baseline.estimatedProfit.liquor.amountMinor ?? 0) + 10000,
    unvalued: baseline.estimatedProfit.liquor.unvalued,
  };
  expect(history.estimatedProfit.liquor).toEqual(expectedLiquorProfit);

  const atEmptying = await valuation(closedAt);
  await post(`/products/${liquor}/prices`, { effectiveDate: daysAgo(1).slice(0, 10), amountMinor: 2500 });
  expect((await valuation()).inventory.liquor.sellingValueMinor).toBe(after.inventory.liquor.sellingValueMinor + 5000);
  expect((await valuation(closedAt)).inventory.liquor.sellingValueMinor).toBe(atEmptying.inventory.liquor.sellingValueMinor);
  expect((await recent()).estimatedProfit.liquor).toEqual(expectedLiquorProfit);

  await post(`/products/${liquor}/prices`, { effectiveDate: priceDate, amountMinor: 3000 });
  const repriced = await recent();
  expect(repriced.points.at(-1)?.inventory.liquor.sellingValueMinor).toBe(after.inventory.liquor.sellingValueMinor + 5000);
  expect((await valuation(closedAt)).inventory.liquor.sellingValueMinor).toBe(atEmptying.inventory.liquor.sellingValueMinor + 10000);
  expect(repriced.estimatedProfit.liquor).toEqual({
    amountMinor: expectedLiquorProfit.amountMinor + 10000,
    unvalued: expectedLiquorProfit.unvalued,
  });
}, 30_000);
