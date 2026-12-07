import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { StockCount } from "../../../../shared/stock-counts";
import type { InventoryValuation } from "../../../../shared/valuation";
import { createApp } from "../app";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const app = createApp(client);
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

function register(amountMinor: number, kind: "unit" | "liquor" = "unit") {
  return post("/products", {
    name: "Valuation test " + crypto.randomUUID(), kind, barcodes: [],
    ...(kind === "unit" && { container: "can", shelf: "beer" }),
    initialPrice: { amountMinor, effectiveDate: "2001-01-01" },
  });
}

async function valuation(at?: string): Promise<InventoryValuation> {
  const response = await app.request(at ? `/api/valuation?${new URLSearchParams({ at })}` : "/api/valuation");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return response.json();
}

test("valuation reports an unavailable stock database", async () => {
  const response = await createApp().request("/api/valuation");
  expect(response.status).toBe(503);
});

integrationTest("values past stock using net costs, effective selling prices, and separate pant", async () => {
  const openingAt = "2001-01-02T12:00:00.000Z";
  const arrivedAt = "2001-01-03T12:00:00.000Z";
  const priceChangeAt = "2001-01-03T23:00:00.000Z";
  const emptyAt = "2001-01-04T12:00:00.000Z";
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
  await post(pricesPath, { effectiveDate: "2001-01-04", amountMinor: 400 });
  const [price] = await (await app.request("/api" + pricesPath)).json() as { id: string }[];
  await post("/stock-counts", {
    countedAt: emptyAt, items: [{ productId: drink, quantity: 5 }],
  });

  const lines = [
    { productId: drink, quantity: 2, unitsPerPack: 3, netAmountMinor: 601, pantMinor: 60 },
    { productId: drink, quantity: 2, netAmountMinor: 203, pantMinor: 20 },
  ];
  const shipment = await post("/shipments", { arrivedAt, lines, returnedPantMinor: 30 });
  await post("/shipments", {
    arrivedAt, lines: [{ productId: liquor, quantity: 2, netAmountMinor: 15501 }],
    pantMinor: 40, returnedPantMinor: 50,
  });
  await post(`/liquor/${liquor}/actions`, { action: "empty", emptiedAt: emptyAt });

  expect(await valuation(openingAt)).toEqual(opening);
  expect(await valuation(arrivedAt)).toMatchObject({
    knownPurchaseValueMinor: arrivalBaseline.knownPurchaseValueMinor + 16707,
    liquorPurchaseValueMinor: arrivalBaseline.liquorPurchaseValueMinor + 15501,
    unknownCostUnits: arrivalBaseline.unknownCostUnits + 2,
    sellingValueMinor: arrivalBaseline.sellingValueMinor + 4000,
    pantPaidMinor: arrivalBaseline.pantPaidMinor + 120,
    pantCreditedMinor: arrivalBaseline.pantCreditedMinor + 80,
  });
  expect((await valuation(priceChangeAt)).sellingValueMinor).toBe(priceBaseline.sellingValueMinor + 5200);
  expect(await valuation(emptyAt)).toMatchObject({
    knownPurchaseValueMinor: emptyBaseline.knownPurchaseValueMinor + 8253,
    liquorPurchaseValueMinor: emptyBaseline.liquorPurchaseValueMinor + 7750.5,
    sellingValueMinor: emptyBaseline.sellingValueMinor + 2400,
  });

  await post(`${pricesPath}/${price!.id}/corrections`, {
    effectiveDate: "2001-01-04", amountMinor: 350, revision: 1, reason: "Corrected the menu price",
  });
  expect((await valuation(priceChangeAt)).sellingValueMinor).toBe(priceBaseline.sellingValueMinor + 4600);
  expect((await valuation(arrivedAt)).sellingValueMinor).toBe(arrivalBaseline.sellingValueMinor + 4000);

  await post(`/shipments/${shipment}/corrections`, {
    arrivedAt, lines: [{ ...lines[0], netAmountMinor: 685 }, lines[1]],
    returnedPantMinor: 30, revision: 1, reason: "Corrected the receipt",
  });
  expect((await valuation(arrivedAt)).knownPurchaseValueMinor).toBe(arrivalBaseline.knownPurchaseValueMinor + 16833);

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

  const earlierAt = "2001-01-01T12:00:00.000Z";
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

integrationTest("values full liquor bottles whether opened or unopened and flags unknown costs", async () => {
  expect((await app.request("/api/valuation?at=2001-02-30T12:00:00Z")).status).toBe(400);
  const before = await valuation();
  const liquor = await register(9000, "liquor");
  await post(`/liquor/${liquor}/opening-stock`, { opened: 1, unopened: 2, costsMinor: [10000, null, 20000] });
  expect(await valuation()).toMatchObject({
    knownPurchaseValueMinor: before.knownPurchaseValueMinor + 30000,
    liquorPurchaseValueMinor: before.liquorPurchaseValueMinor + 30000,
    unknownCostBottles: before.unknownCostBottles + 1,
    sellingValueMinor: before.sellingValueMinor,
  });
});
