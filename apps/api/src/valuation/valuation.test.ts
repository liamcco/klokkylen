import { afterAll, expect, setSystemTime, test } from "bun:test";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { withInventoryTransaction } from "../inventory/transaction";
import { post as postLedger } from "../ledger";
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

integrationTest("values remaining liquor at bottle cost and its configured price per shot", async () => {
  const before = await valuation();
  const liquor = await post("/products", {
    name: "Half bottle " + crypto.randomUUID(), kind: "liquor", barcodes: [], volumeMl: 700,
    alcoholByVolume: 40, pourMl: 50, initialPrice: { amountMinor: 3000, effectiveDate: "2001-01-01" },
  });
  await buyBottles(liquor, new Date(Date.now() - 120_000).toISOString(), 1, 14000);
  const [bottle] = await bottlesOf(liquor);
  await withInventoryTransaction(drizzle({ client: client! }), (tx) => postLedger(tx, {
    kind: "waste", wasteReason: "spilt", effectiveAt: new Date(Date.now() - 60_000), backdatingReason: null,
    note: null, accountId: null, lines: [{ productId: liquor, bottleId: bottle!.id, quantity: 350, unitCostMinor: null, note: null }],
  }));
  const after = await valuation();
  expect(after.inventory.liquor.purchaseValueMinor).toBeCloseTo(before.inventory.liquor.purchaseValueMinor + 7000, 6);
  expect(after.inventory.liquor.sellingValueMinor).toBe(before.inventory.liquor.sellingValueMinor + 21000);
  expect(after.inventory.liquor.stockSize).toBeCloseTo(before.inventory.liquor.stockSize + 9.205, 6);
});

integrationTest("flags a negative drink balance at the selected time and clears it after a void", async () => {
  const drink = await register(300);
  const at = new Date(Date.now() - 60_000).toISOString();
  const waste = await post("/waste", { effectiveAt: at, reason: "broken", lines: [{ productId: drink, quantity: 2 }] });
  expect((await valuation(at)).negativeBalances).toContainEqual(expect.objectContaining({ productId: drink, quantity: -2 }));
  expect((await app.request(`/api/records/${waste}/void`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: "Mistake" }),
  })).status).toBe(200);
  expect((await valuation(at)).negativeBalances.some((item) => item.productId === drink)).toBe(false);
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
  const openingCount = (openingUnitCostMinor: number) => post("/stock-counts", {
    effectiveAt: openingAt, partial: true,
    items: [{ productId: drink, quantity: 4, openingUnitCostMinor }, { productId: unknown, quantity: 2 }],
  });
  const count = await openingCount(125);
  const opening = await valuation(openingAt);
  expect(opening).toMatchObject({
    at: openingAt,
    knownPurchaseValueMinor: openingBaseline.knownPurchaseValueMinor + 500,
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
  await post("/stock-counts", { effectiveAt: emptyAt, partial: true, items: [{ productId: drink, quantity: 5 }] });

  // A backdated Inköp averages its net cost, excluding pant, into the opening stock: (4 × 125 + 601 + 203) / 12.
  const lines = [
    { productId: drink, quantity: 2, unitsPerPack: 3, netAmountMinor: 601, pantPerCanMinor: 10 },
    { productId: drink, quantity: 2, netAmountMinor: 203, pantPerCanMinor: 10 },
  ];
  await post("/stock-purchases", { effectiveAt: arrivedAt, lines });
  await buyBottles(liquor, arrivedAt, 2, 15501);
  await emptyBottle(liquor, emptyAt);

  expect(await valuation(openingAt)).toEqual(opening);
  const arrival = await valuation(arrivedAt);
  expect(arrival.drinkPurchaseValueMinor).toBeCloseTo(arrivalBaseline.drinkPurchaseValueMinor + 1304, 6);
  expect(arrival).toMatchObject({
    liquorPurchaseValueMinor: arrivalBaseline.liquorPurchaseValueMinor + 15501,
    sellingValueMinor: arrivalBaseline.sellingValueMinor + 4000,
  });
  expect((await valuation(priceChangeAt)).sellingValueMinor).toBe(priceBaseline.sellingValueMinor + 5200);
  const emptied = await valuation(emptyAt);
  expect(emptied.knownPurchaseValueMinor).toBeCloseTo(emptyBaseline.knownPurchaseValueMinor + 7750.5 + 5 * 1304 / 12, 6);
  expect(emptied).toMatchObject({
    liquorPurchaseValueMinor: emptyBaseline.liquorPurchaseValueMinor + 7750.5,
    sellingValueMinor: emptyBaseline.sellingValueMinor + 2400,
  });

  // A price saved later for the same date replaces the earlier one.
  await post(pricesPath, { effectiveDate, amountMinor: 350 });
  expect((await valuation(priceChangeAt)).sellingValueMinor).toBe(priceBaseline.sellingValueMinor + 4600);
  expect((await valuation(arrivedAt)).sellingValueMinor).toBe(arrivalBaseline.sellingValueMinor + 4000);

  // The opening stock was donated: the count is voided and entered again at cost 0, which re-posts the average.
  const voided = await app.request(`/api/records/${count}/void`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: "Opening stock was donated" }),
  });
  expect(voided.status).toBe(200);
  await openingCount(0);
  expect(await valuation(openingAt)).toMatchObject({
    knownPurchaseValueMinor: openingBaseline.knownPurchaseValueMinor,
    sellingValueMinor: openingBaseline.sellingValueMinor + 1600,
  });
  expect((await valuation(emptyAt)).drinkPurchaseValueMinor).toBeCloseTo(emptyBaseline.drinkPurchaseValueMinor + 5 * 804 / 12, 6);

  // An earlier count of the drink without Förvalt inköpspris has no cost; the later counts still hold.
  const earlierAt = dateAt(5, 12);
  const earlierBaseline = await valuation(earlierAt);
  await post("/stock-counts", { effectiveAt: earlierAt, partial: true, items: [{ productId: drink, quantity: 6 }] });
  expect(await valuation(earlierAt)).toMatchObject({
    knownPurchaseValueMinor: earlierBaseline.knownPurchaseValueMinor,
    sellingValueMinor: earlierBaseline.sellingValueMinor + 1800,
  });
  expect((await valuation(openingAt)).sellingValueMinor).toBe(openingBaseline.sellingValueMinor + 1600);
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
    name: "Shot valuation " + crypto.randomUUID(), kind: "liquor", barcodes: [], volumeMl: 500, alcoholByVolume: 32, pourMl: 50,
  });
  await post("/stock-counts", {
    effectiveAt: openedAt, partial: true, backdatingReason: "Counted before tracking started",
    items: [{ productId: can, quantity: 5, openingUnitCostMinor: 200 }, { productId: glassBottle, quantity: 5, openingUnitCostMinor: 100 }],
  });
  await post("/stock-counts", {
    effectiveAt: closedAt, partial: true,
    items: [{ productId: can, quantity: 3 }, { productId: glassBottle, quantity: 3 }],
  });
  await buyBottles(liquor, openedAt, 2, 20000);
  const [countedBottle, emptiedBottle] = await bottlesOf(liquor);
  await post("/stock-counts", {
    effectiveAt: closedAt, partial: true, items: [], bottles: [{ bottleId: countedBottle!.id, remainingMl: 100 }],
  });
  await post(`/liquor/bottles/${emptiedBottle!.id}/emptying`, { effectiveAt: closedAt });

  const after = await valuation();
  expect(after.inventory.drinks.purchaseValueMinor).toBeCloseTo(before.inventory.drinks.purchaseValueMinor + 900, 6);
  expect(after.inventory.drinks).toMatchObject({
    stockSize: before.inventory.drinks.stockSize + 6,
    sellingValueMinor: before.inventory.drinks.sellingValueMinor + 4500,
  });
  expect(after.inventory.liquor.stockSize).toBeCloseTo(before.inventory.liquor.stockSize + 2.104, 6);
  expect(after.inventory.liquor).toMatchObject({
    purchaseValueMinor: before.inventory.liquor.purchaseValueMinor + 2000,
    sellingValueMinor: before.inventory.liquor.sellingValueMinor + 4000,
  });
  setSystemTime(Date.now() - 60_000);
  const history = await recent().finally(() => setSystemTime());
  expect(history.points.at(-1)?.inventory).toEqual(after.inventory);
  expect(history.estimatedProfit.drinks.amountMinor).toBe((baseline.estimatedProfit.drinks.amountMinor ?? 0) + 2400);
  const expectedLiquorProfit = {
    amountMinor: (baseline.estimatedProfit.liquor.amountMinor ?? 0) + 8000,
    unrecordedSales: baseline.estimatedProfit.liquor.unrecordedSales + 400,
    unvalued: baseline.estimatedProfit.liquor.unvalued,
  };
  expect(history.estimatedProfit.liquor).toEqual(expectedLiquorProfit);

  const atEmptying = await valuation(closedAt);
  await post(`/products/${liquor}/prices`, { effectiveDate: daysAgo(1).slice(0, 10), amountMinor: 2500 });
  expect((await valuation()).inventory.liquor.sellingValueMinor).toBe(after.inventory.liquor.sellingValueMinor + 1000);
  expect((await valuation(closedAt)).inventory.liquor.sellingValueMinor).toBe(atEmptying.inventory.liquor.sellingValueMinor);
  expect((await recent()).estimatedProfit.liquor).toEqual(expectedLiquorProfit);

  await post(`/products/${liquor}/prices`, { effectiveDate: priceDate, amountMinor: 3000 });
  const repriced = await recent();
  expect(repriced.points.at(-1)?.inventory.liquor.sellingValueMinor).toBe(after.inventory.liquor.sellingValueMinor + 1000);
  expect((await valuation(closedAt)).inventory.liquor.sellingValueMinor).toBe(atEmptying.inventory.liquor.sellingValueMinor + 2000);
  expect(repriced.estimatedProfit.liquor).toEqual({
    amountMinor: expectedLiquorProfit.amountMinor + 8000,
    unrecordedSales: expectedLiquorProfit.unrecordedSales,
    unvalued: expectedLiquorProfit.unvalued,
  });
});

integrationTest("Allt groups movements by Oslo day and matches Lagervärde at each point", async () => {
  const buyAt = "2026-03-28T16:00:00.000Z";
  const countAt = "2026-03-28T20:00:00.000Z";
  const closes = ["2026-03-28T22:59:59.999Z", "2026-03-29T21:59:59.999Z"];
  const drink = await register(500);
  await post("/stock-purchases", {
    effectiveAt: buyAt, backdatingReason: "History test",
    lines: [{ productId: drink, quantity: 10, netAmountMinor: 1000 }],
  });
  await post("/stock-counts", {
    effectiveAt: countAt, partial: true, backdatingReason: "History test",
    items: [{ productId: drink, quantity: 7 }],
  });
  const price = await post(`/products/${drink}/prices`, { effectiveDate: "2026-03-29", amountMinor: 600 });

  const statements: string[] = [];
  const historyClient = postgres(url!, { debug: (_connection, query) => statements.push(query) });
  try {
    const historyApp = createApp(historyClient, signedInAsAdmin);
    async function allHistory() {
      const response = await historyApp.request("/api/history?range=all");
      expect(response.status).toBe(200);
      return await response.json() as InventoryHistory;
    }

    const history = await allHistory();
    expect(statements.filter((query) => !query.includes("pg_catalog."))).toHaveLength(1);
    const dates = history.points.map(({ at }) => new Date(at).toISOString());
    expect(dates).toEqual(expect.arrayContaining(closes));
    expect(dates).not.toContain(buyAt);
    expect(dates).not.toContain(countAt);
    for (const point of history.points) {
      const at = new Date(point.at).toISOString();
      const value = await valuation(at);
      expect(point.inventory).toEqual(value.inventory);
    }

    expect((await app.request(`/api/records/${price}/void`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: "Wrong price" }),
    })).status).toBe(200);
    const restated = await allHistory();
    const latest = restated.points.at(-1)!;
    expect(latest.inventory).toEqual((await valuation(new Date(latest.at).toISOString())).inventory);
    expect(latest.inventory.drinks.sellingValueMinor).toBe(history.points.at(-1)!.inventory.drinks.sellingValueMinor - 700);
  } finally {
    await historyClient.end();
  }
});
