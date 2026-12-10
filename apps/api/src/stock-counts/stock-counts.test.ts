import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { ProductList } from "@klokkylen/contracts/catalogue";
import { needsZeroCheck, type ExpectedBottle, type ExpectedStock, type StockCount, type StockCountSummary } from "@klokkylen/contracts/stock-counts";
import type { LiquorProductDetail } from "@klokkylen/contracts/liquor";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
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

async function register(extra: Record<string, unknown> = {}) {
  const response = await request("/products", "POST", {
    name: "Count drink " + crypto.randomUUID(), kind: "unit", container: "can", shelf: "beer", barcodes: [],
    initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" }, ...extra,
  });
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function purchase(productId: string, effectiveAt: string, quantity: number, unitCostMinor: number) {
  const response = await request("/stock-purchases", "POST", {
    effectiveAt, lines: [{ productId, quantity, netAmountMinor: quantity * unitCostMinor }],
  });
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}

type Item = { productId: string; quantity: number; openingUnitCostMinor?: number | null };

async function count(items: Item[], effectiveAt?: string, partial = true) {
  const response = await request("/stock-counts", "POST", { effectiveAt, partial, items });
  expect(response.status).toBe(201);
  return await response.json() as StockCount;
}

async function countDetails(id: string) {
  const response = await request(`/stock-counts/${id}`);
  expect(response.status).toBe(200);
  return await response.json() as StockCount;
}

async function expectedStock(at?: string) {
  const response = await request("/stock-counts/expected" + (at ? "?" + new URLSearchParams({ at }) : ""));
  expect(response.status).toBe(200);
  return await response.json() as ExpectedStock[];
}

async function balance(productId: string) {
  const response = await request("/products");
  expect(response.status).toBe(200);
  return (await response.json() as ProductList).products.find(({ id }) => id === productId)?.expectedStock;
}

function voidRecord(id: string) {
  return request(`/records/${id}/void`, "POST", { reason: "Counted the wrong shelf" });
}

integrationTest("a count moves each drink to the counted quantity from its expected stock just before the count", async () => {
  const beer = await register();
  const untracked = await register();
  await purchase(beer, minutesAgo(60), 10, 1000);

  const expected = await expectedStock(minutesAgo(30));
  expect(expected.find(({ id }) => id === beer)).toMatchObject({ expectedStock: 10, active: true });
  expect(expected.find(({ id }) => id === untracked)).toMatchObject({ expectedStock: null });

  const saved = await count([{ productId: beer, quantity: 7 }], minutesAgo(30));
  expect(saved).toMatchObject({ status: "saved", partial: true, fromReport: false, savedBy: null });
  expect(saved.items).toEqual([expect.objectContaining({
    productId: beer, quantity: 7, expectedQuantity: 10, difference: -3, openingStock: false, unitCostMinor: 1000, unknownCost: false,
  })]);
  expect(saved.movements).toEqual([expect.objectContaining({ productId: beer, quantity: -3, balanceBefore: 10, balanceAfter: 7 })]);
  expect(await balance(beer)).toBe(7);
  expect(await countDetails(saved.id)).toEqual(saved);

  const listed = await request("/stock-counts");
  expect((await listed.json() as StockCountSummary[]).find(({ id }) => id === saved.id))
    .toEqual({ id: saved.id, status: "saved", effectiveAt: saved.effectiveAt, recordedAt: saved.recordedAt, partial: true, fromReport: false });
});

integrationTest("a backdated Inköp or void before a count leaves the stock after it as counted and changes only the count difference", async () => {
  const beer = await register();
  await purchase(beer, minutesAgo(120), 10, 1000);
  const counted = await count([{ productId: beer, quantity: 8 }], minutesAgo(60));
  await purchase(beer, minutesAgo(30), 5, 1000);
  expect(await balance(beer)).toBe(13);

  const backdated = await purchase(beer, minutesAgo(90), 4, 1000);
  expect((await countDetails(counted.id)).items[0]).toMatchObject({ quantity: 8, expectedQuantity: 14, difference: -6 });
  expect(await balance(beer)).toBe(13);

  expect((await voidRecord(backdated)).status).toBe(200);
  expect((await countDetails(counted.id)).items[0]).toMatchObject({ quantity: 8, expectedQuantity: 10, difference: -2 });
  expect(await balance(beer)).toBe(13);

  expect((await voidRecord(counted.id)).status).toBe(200);
  expect(await countDetails(counted.id)).toMatchObject({
    status: "void", voidReason: "Counted the wrong shelf", movements: [],
    items: [{ productId: beer, quantity: 8, expectedQuantity: null, difference: null }],
  });
  expect(await balance(beer)).toBe(15);
});

integrationTest("at the same effective time a count overrides an Inköp saved after it", async () => {
  const beer = await register();
  const at = minutesAgo(20);
  const counted = await count([{ productId: beer, quantity: 6, openingUnitCostMinor: 800 }], at);
  await purchase(beer, at, 24, 1000);
  expect(await balance(beer)).toBe(6);
  expect((await countDetails(counted.id)).items[0]).toMatchObject({ expectedQuantity: 24, difference: -18 });
});

integrationTest("write-offs at the count's time affect the difference only when saved before the count", async () => {
  const beer = await register();
  const at = minutesAgo(20);
  const writeOff = (kind: "waste" | "representation", quantity: number) => request(`/${kind}`, "POST", {
    effectiveAt: at, ...(kind === "waste" && { reason: "broken" }), lines: [{ productId: beer, quantity }],
  });
  await purchase(beer, at, 10, 1000);
  const before = await writeOff("waste", 2);
  expect(before.status).toBe(201);
  const saved = await count([{ productId: beer, quantity: 7 }], at);
  const after = await writeOff("representation", 3);
  expect(after.status).toBe(201);
  expect((await countDetails(saved.id)).items[0]).toMatchObject({ expectedQuantity: 8, difference: -1 });
  expect(await balance(beer)).toBe(4);

  expect((await voidRecord((await before.json()).id)).status).toBe(200);
  expect((await countDetails(saved.id)).items[0]).toMatchObject({ expectedQuantity: 10, difference: -3 });
  expect(await balance(beer)).toBe(4);
});

integrationTest("a full count needs every Zero check drink counted, and a partial count none", async () => {
  const counted = await register();
  const left = await register();
  const inactiveEmpty = await register();
  await purchase(counted, minutesAgo(30), 6, 1000);
  await purchase(left, minutesAgo(30), 4, 1000);
  await purchase(inactiveEmpty, minutesAgo(30), 2, 1000);
  await count([{ productId: inactiveEmpty, quantity: 0 }], minutesAgo(25));
  expect((await request(`/products/${inactiveEmpty}/status`, "PATCH", { active: false })).status).toBe(200);

  const full = { partial: false, items: [{ productId: counted, quantity: 5 }] };
  const refused = await request("/stock-counts", "POST", full);
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ code: "ZERO_CHECK_REQUIRED" });
  expect(await balance(counted)).toBe(6);

  await count([{ productId: counted, quantity: 5 }]);
  expect(await balance(counted)).toBe(5);

  // Other drinks in the database are confirmed at their expected stock, so the count leaves them unchanged.
  const zeroCheck = (await expectedStock()).filter(needsZeroCheck);
  expect(zeroCheck.map(({ id }) => id)).toContain(left);
  expect(zeroCheck.map(({ id }) => id)).not.toContain(inactiveEmpty);
  const others = zeroCheck.filter(({ id }) => id !== counted && id !== left)
    .map(({ id, expectedStock }) => ({ productId: id, quantity: Math.max(expectedStock ?? 0, 0) }));
  const expectedBottles = await (await request("/stock-counts/expected-bottles")).json() as ExpectedBottle[];
  const response = await request("/stock-counts", "POST", {
    ...full,
    items: [...full.items, { productId: left, quantity: 0 }, ...others],
    bottles: expectedBottles.map(({ bottleId, remainingMl }) => ({ bottleId, remainingMl: Math.max(remainingMl, 0) })),
  });
  expect(response.status).toBe(201);
  const saved = await response.json() as StockCount;
  expect(saved.partial).toBe(false);
  expect(saved.effectiveAt).toBe(saved.recordedAt);
  expect(await balance(left)).toBe(0);
  expect(await balance(inactiveEmpty)).toBe(0);
});

integrationTest("a count surplus is valued at the average cost, then Förvalt inköpspris, then 0 with a flag", async () => {
  const averaged = await register({ purchasePriceMinor: 900 });
  const defaulted = await register({ purchasePriceMinor: 900 });
  const entered = await register({ purchasePriceMinor: 900 });
  const unknown = await register();
  await purchase(averaged, minutesAgo(30), 2, 1000);

  const saved = await count([
    { productId: averaged, quantity: 5 },
    { productId: defaulted, quantity: 4 },
    { productId: entered, quantity: 3, openingUnitCostMinor: 1200 },
    { productId: unknown, quantity: 3 },
  ]);
  const item = (productId: string) => saved.items.find((item) => item.productId === productId);
  expect(item(averaged)).toMatchObject({ difference: 3, unitCostMinor: 1000, openingStock: false, unknownCost: false });
  expect(item(defaulted)).toMatchObject({ difference: 4, unitCostMinor: 900, openingStock: true, unknownCost: false });
  expect(item(entered)).toMatchObject({ difference: 3, unitCostMinor: 1200, openingStock: true, unknownCost: false });
  expect(item(unknown)).toMatchObject({ difference: 3, unitCostMinor: 0, openingStock: true, unknownCost: true });
  expect(saved.movements.find(({ productId }) => productId === entered)).toMatchObject({ averageCostAfterMinor: 1200 });

  // An Inköp backdated before the opening count gives the drink an average cost, which the surplus now takes.
  await purchase(unknown, minutesAgo(60), 1, 700);
  expect((await countDetails(saved.id)).items.find(({ productId }) => productId === unknown))
    .toMatchObject({ expectedQuantity: 1, difference: 2, unitCostMinor: 700, openingStock: false, unknownCost: false });
});

integrationTest("unknown opening cost takes a later fallback while a known zero survives replay", async () => {
  const beer = await register();
  const at = minutesAgo(40);
  const opening = await count([{ productId: beer, quantity: 2 }], at);
  const unknown = await count([{ productId: beer, quantity: 3 }], minutesAgo(30));
  expect(unknown.items[0]).toMatchObject({ difference: 1, unitCostMinor: 0, unknownCost: true });
  const changed = await request(`/products/${beer}`, "PUT", {
    name: "Count drink with default", kind: "unit", container: "can", shelf: "beer", barcodes: [], purchasePriceMinor: 900,
  });
  expect(changed.status).toBe(200);
  const fallback = await count([{ productId: beer, quantity: 4 }], minutesAgo(20));
  expect(fallback.items[0]).toMatchObject({ difference: 1, unitCostMinor: 900, unknownCost: false });
  expect(fallback.movements[0]).toMatchObject({ averageCostAfterMinor: 225 });

  const free = await purchase(beer, minutesAgo(50), 1, 0);
  expect((await countDetails(opening.id)).items[0]).toMatchObject({ unitCostMinor: 0, unknownCost: false });
  expect((await countDetails(fallback.id)).items[0]).toMatchObject({ unitCostMinor: 0, unknownCost: false });
  expect((await voidRecord(free)).status).toBe(200);
  expect((await countDetails(unknown.id)).items[0]).toMatchObject({ unitCostMinor: 0, unknownCost: true });
  expect((await countDetails(fallback.id)).items[0]).toMatchObject({ unitCostMinor: 900, unknownCost: false });
});

integrationTest("a retried count returns the original result, and invalid counts are refused", async () => {
  const beer = await register();
  const key = crypto.randomUUID();
  const body = { partial: true, items: [{ productId: beer, quantity: 3 }] };
  const [first, retry] = await Promise.all([request("/stock-counts", "POST", body, key), request("/stock-counts", "POST", body, key)]);
  expect([first.status, retry.status]).toEqual([201, 201]);
  expect(await first.json()).toEqual(await retry.json());
  expect(await balance(beer)).toBe(3);
  expect((await request("/stock-counts", "POST", { ...body, partial: false }, key)).status).toBe(409);

  expect((await request("/stock-counts", "POST", { items: body.items })).status).toBe(400);
  expect((await request("/stock-counts", "POST", { ...body, items: [{ productId: beer, quantity: -1 }] })).status).toBe(400);
  const future = await request("/stock-counts", "POST", { ...body, effectiveAt: minutesAgo(-6) });
  expect(await future.json()).toMatchObject({ code: "FUTURE_EFFECTIVE_TIME" });
  const old = await request("/stock-counts", "POST", { ...body, effectiveAt: minutesAgo(8 * 24 * 60) });
  expect(await old.json()).toMatchObject({ code: "REASON_REQUIRED" });
  expect((await request(`/stock-counts/${crypto.randomUUID()}`)).status).toBe(404);
});

integrationTest("counting a full 700 ml bottle at 60% posts a 280 ml shortfall and opens it", async () => {
  const gin = await register({ kind: "liquor", container: undefined, shelf: undefined, volumeMl: 700 });
  const purchaseId = await purchase(gin, minutesAgo(40), 1, 14000);
  const stock = async () => await (await request(`/liquor/${gin}`)).json() as LiquorProductDetail;
  const { bottles: [bottle] } = await stock();
  const bottleId = bottle!.id;
  const effectiveAt = minutesAgo(20);
  const response = await request("/stock-counts", "POST", {
    effectiveAt, partial: true, items: [], bottles: [{ bottleId, remainingMl: 420 }],
  });
  expect(response.status).toBe(201);
  const saved = await response.json();
  expect(saved).toMatchObject({
    bottles: [{ bottleId, remainingMl: 420, expectedMl: 700, differenceMl: -280 }],
    movements: [{ bottleId, quantity: -280, unitCostMinor: 20, balanceAfter: 420 }],
  });
  expect(await stock()).toMatchObject({ bottles: [{ id: bottleId, remainingMl: 420, status: "opened", openedAt: effectiveAt }] });

  expect((await voidRecord(purchaseId)).status).toBe(200);
  expect(await countDetails(saved.id)).toMatchObject({
    bottles: [{ bottleId, remainingMl: 420, expectedMl: 0, differenceMl: 420 }],
  });
  expect(await stock()).toMatchObject({ bottles: [{ id: bottleId, remainingMl: 420, status: "unopened" }] });
});

integrationTest("a full count must resolve each present bottle and can confirm a bottle gone", async () => {
  const gin = await register({ kind: "liquor", container: undefined, shelf: undefined, volumeMl: 700 });
  await purchase(gin, minutesAgo(30), 2, 14000);
  const at = minutesAgo(20);
  const path = "/stock-counts/expected-bottles?" + new URLSearchParams({ at });
  const expectedResponse = await request(path);
  expect(expectedResponse.status).toBe(200);
  const expected = await expectedResponse.json() as ExpectedBottle[];
  const present = expected.filter(({ productId }) => productId === gin);
  expect(present.map(({ remainingMl }) => remainingMl)).toEqual([700, 700]);
  const blind = await (await request("/stock-counts/bottles?" + new URLSearchParams({ at }))).json();
  expect(blind).toContainEqual(expect.objectContaining({ bottleId: present[0]!.bottleId, volumeMl: 700 }));
  expect(blind.find(({ bottleId }: { bottleId: string }) => bottleId === present[0]!.bottleId)).not.toHaveProperty("remainingMl");

  const items = (await expectedStock(at)).filter(needsZeroCheck)
    .map(({ id, expectedStock }) => ({ productId: id, quantity: Math.max(expectedStock ?? 0, 0) }));
  const missing = present[1]!.bottleId;
  const bottles = expected.filter(({ bottleId }) => bottleId !== missing)
    .map(({ bottleId, remainingMl }) => ({ bottleId, remainingMl: Math.max(remainingMl, 0) }));
  const full = { partial: false, effectiveAt: at, items };
  const refused = await request("/stock-counts", "POST", { ...full, bottles });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ code: "ZERO_CHECK_REQUIRED" });

  const saved = await request("/stock-counts", "POST", { ...full, bottles: [...bottles, { bottleId: missing, remainingMl: 0 }] });
  expect(saved.status).toBe(201);
  const { bottles: stock } = await (await request(`/liquor/${gin}`)).json();
  expect(stock.find(({ id }: { id: string }) => id === missing)).toMatchObject({ remainingMl: 0, status: "empty", openedAt: at });
});

integrationTest("a found bottle enters stock at its counted fill and the catalogue’s default bottle cost", async () => {
  const rum = await register({ kind: "liquor", container: undefined, shelf: undefined, volumeMl: 700, purchasePriceMinor: 21000 });
  const response = await request("/stock-counts", "POST", {
    partial: true, items: [], foundBottles: [{ productId: rum, remainingMl: 350 }],
  });
  expect(response.status).toBe(201);
  const saved = await response.json();
  expect(saved).toMatchObject({
    bottles: [{ productId: rum, found: true, expectedMl: 0, remainingMl: 350, differenceMl: 350 }],
    movements: [{ productId: rum, quantity: 350, unitCostMinor: 30, balanceAfter: 350 }],
  });
  const stock = async () => await (await request(`/liquor/${rum}`)).json() as LiquorProductDetail;
  expect(await stock()).toMatchObject({ bottles: [{ remainingMl: 350, costMinor: 21000, status: "opened", stockPurchaseId: null, stockCountId: saved.id }] });
  expect((await voidRecord(saved.id)).status).toBe(200);
  expect(await stock()).toEqual({ bottles: [] });
  expect(await countDetails(saved.id)).toMatchObject({
    bottles: [{ productId: rum, found: true, remainingMl: 350, expectedMl: null }],
    movements: [],
  });
});
