import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { ProductList } from "@klokkylen/contracts/catalogue";
import { needsZeroCheck, type ExpectedStock, type StockCount, type StockCountSummary } from "@klokkylen/contracts/stock-counts";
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
  const saved = await count([{ productId: counted, quantity: 5 }, { productId: left, quantity: 0 }, ...others], undefined, false);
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
