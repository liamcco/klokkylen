import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { LiquorBottle, LiquorProduct } from "@klokkylen/contracts/liquor";
import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const app = createApp(client, signedInAsAdmin);
const integrationTest = test.skipIf(!client);
afterAll(async () => client?.end());

function request(path: string, method = "GET", body?: object, key?: string) {
  return app.request("/api" + path, {
    method,
    headers: { "Content-Type": "application/json", ...(key && { "Idempotency-Key": key }) },
    body: body && JSON.stringify(body),
  });
}

async function post(path: string, body: object) {
  const response = await request(path, "POST", body);
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}

function register(kind: "liquor" | "unit" = "liquor") {
  return post("/products", {
    name: "Bottle test " + crypto.randomUUID(), kind, barcodes: [],
    ...(kind === "unit" && { container: "can", shelf: "beer" }),
    initialPrice: { amountMinor: 0, effectiveDate: "2025-01-01" },
  });
}

async function counts(id: string) {
  const response = await request("/liquor");
  expect(response.status).toBe(200);
  return (await response.json() as LiquorProduct[]).find((product) => product.id === id);
}

async function bottles(id: string) {
  const response = await request(`/liquor/${id}`);
  expect(response.status).toBe(200);
  return (await response.json() as { bottles: LiquorBottle[] }).bottles;
}

function correct(bottle: LiquorBottle, action: LiquorBottle["history"][number]["action"], reason: string, fields = {}) {
  return post(`/liquor/bottles/${bottle.id}/corrections`, { action, reason, revision: bottle.revision, ...fields });
}

integrationTest("opening stock records individual known or unknown costs and saves only once", async () => {
  const productId = await register();
  const openingStock = `/liquor/${productId}/opening-stock`;
  expect(await counts(productId)).toMatchObject({ opened: 0, unopened: 0, hasOpeningStock: false });
  await post(openingStock, { opened: 1, unopened: 2, costMinor: null });
  expect((await request(openingStock, "POST", { opened: 1, unopened: 2 })).status).toBe(409);
  expect(await counts(productId)).toMatchObject({ opened: 1, unopened: 2, hasOpeningStock: true });
  const stock = await bottles(productId);
  expect(stock).toHaveLength(3);
  expect(stock.map(({ costMinor, origin }) => ({ costMinor, origin }))).toEqual(Array(3).fill({ costMinor: null, origin: "opening-stock" }));
  const [bottle] = stock;
  await correct(bottle!, "set-cost", "Found the original receipt", { costMinor: 18500 });
  expect((await bottles(productId))[0]).toMatchObject({ costMinor: 18500, history: [
    { action: "set-cost", previous: { costMinor: null }, reason: "Found the original receipt" },
  ] });

  const another = await register();
  await post(`/liquor/${another}/opening-stock`, { opened: 1, unopened: 2, costsMinor: [12500, null, 16000] });
  const mixed = await bottles(another);
  expect(mixed.find(({ openedAt }) => openedAt)).toMatchObject({ costMinor: 12500 });
  expect(mixed.filter(({ openedAt }) => !openedAt).map(({ costMinor }) => costMinor)).toEqual(expect.arrayContaining([null, 16000]));
  const beer = await register("unit");
  expect((await request(`/liquor/${beer}/opening-stock`, "POST", { opened: 0, unopened: 1 })).status).toBe(404);
  expect(await counts(beer)).toBeUndefined();
});

integrationTest("a retried group action opens only its original bottle", async () => {
  const productId = await register();
  await post(`/liquor/${productId}/opening-stock`, { opened: 0, unopened: 2 });
  const path = `/liquor/${productId}/actions`;
  const key = crypto.randomUUID();
  const first = await request(path, "POST", { action: "open" }, key);
  const retry = await request(path, "POST", { action: "open" }, key);
  expect([first.status, retry.status]).toEqual([201, 201]);
  expect(await retry.json()).toEqual(await first.json());
  expect(await counts(productId)).toMatchObject({ opened: 1, unopened: 1 });
  expect((await request(path, "POST", { action: "empty" }, key)).status).toBe(409);
  expect((await request(path, "POST", { action: "open" }, crypto.randomUUID())).status).toBe(201);
  expect(await counts(productId)).toMatchObject({ opened: 2, unopened: 0 });
});

integrationTest("keeps bottle history visible after a purchased bottle is emptied", async () => {
  const productId = await register();
  expect(await counts(productId)).toMatchObject({ hasBottleHistory: false, hasPastStock: false });
  await post("/stock-purchases", {
    arrivedAt: "2025-01-02T14:00:00.000Z",
    lines: [{ productId, quantity: 1, netAmountMinor: 10000 }],
  });
  await post(`/liquor/${productId}/actions`, { action: "open" });
  await post(`/liquor/${productId}/actions`, { action: "empty" });

  expect(await counts(productId)).toMatchObject({
    opened: 0, unopened: 0, hasOpeningStock: false, hasBottleHistory: true, hasPastStock: true,
  });
  expect((await request(`/products/${productId}/status`, "PATCH", { active: false })).status).toBe(200);
  expect(await counts(productId)).toMatchObject({ opened: 0, unopened: 0, hasPastStock: true });

  const scheduledProductId = await register();
  await post("/stock-purchases", {
    arrivedAt: "2099-02-03T14:00:00Z",
    lines: [{ productId: scheduledProductId, quantity: 1, netAmountMinor: 10000 }],
  });
  expect(await counts(scheduledProductId)).toMatchObject({
    opened: 0, unopened: 0, hasBottleHistory: true, hasPastStock: false,
  });
});

integrationTest("counts found bottles after stock runs out and rejects a concurrent second count", async () => {
  const productId = await register();
  await post("/stock-purchases", {
    arrivedAt: "2025-01-02T14:00:00.000Z",
    lines: [{ productId, quantity: 1, netAmountMinor: 10000 }],
  });
  await post(`/liquor/${productId}/actions`, { action: "empty" });
  const path = `/liquor/${productId}/stock-count`;
  expect((await request(path, "POST", { opened: 0, unopened: 0 })).status).toBe(400);

  const count = { opened: 1, unopened: 1 };
  const responses = await Promise.all([request(path, "POST", count), request(path, "POST", count)]);
  expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(await counts(productId)).toMatchObject({ opened: 1, unopened: 1, hasOpeningStock: false });
  expect((await request(`/liquor/${productId}/opening-stock`, "POST", count)).status).toBe(409);
  const stock = (await bottles(productId)).filter(({ emptiedAt }) => !emptiedAt);
  expect(stock).toHaveLength(2);
  expect(stock.every(({ costMinor, stockPurchaseId, origin }) => costMinor === null && stockPurchaseId === null && origin === "stock-count")).toBe(true);
});

integrationTest("group actions use arrival order, and corrections keep their prior values", async () => {
  const productId = await register();
  const actions = `/liquor/${productId}/actions`;
  const line = { productId, quantity: 1, netAmountMinor: 10000 };
  const arrival = "2025-01-02T14:00:00.000Z";
  await post("/stock-purchases", { arrivedAt: "2025-02-03T14:00:00Z", lines: [line] });
  await post("/stock-purchases", { arrivedAt: arrival, lines: [line] });
  await post("/stock-purchases", { arrivedAt: "2099-02-03T14:00:00Z", lines: [line] });
  const [oldest, newer] = await bottles(productId);
  expect(await counts(productId)).toMatchObject({ opened: 0, unopened: 2 });

  expect(await post(actions, { action: "open" })).toBe(oldest!.id);
  const opened = (await bottles(productId))[0]!;
  expect(opened.openedAt).not.toBeNull();
  expect(await post(actions, { action: "empty" })).toBe(opened.id);
  const emptied = (await bottles(productId))[0]!;
  expect(emptied.emptiedAt).not.toBeNull();
  expect(await counts(productId)).toMatchObject({ opened: 0, unopened: 1 });
  await correct(emptied, "correct-emptying", "Earlier time from closing log", { emptiedAt: opened.openedAt });
  const corrected = (await bottles(productId))[0]!;
  expect(corrected.emptiedAt).toBe(opened.openedAt);
  expect(corrected.history[0]).toMatchObject({ action: "correct-emptying", previous: { emptiedAt: emptied.emptiedAt } });
  await correct(corrected, "restore", "Bottle still had liquor");
  const restored = (await bottles(productId))[0]!;
  expect(restored).toMatchObject({ openedAt: opened.openedAt, emptiedAt: null, history: [
    expect.objectContaining({ action: "restore", previous: { emptiedAt: corrected.emptiedAt, openedAt: opened.openedAt, costMinor: 10000 } }),
    ...corrected.history,
  ] });
  await correct(restored, "reverse-opening", "The seal was intact");
  const unopened = (await bottles(productId))[0]!;
  expect(unopened.history[0]).toMatchObject({ action: "reverse-opening", previous: { openedAt: opened.openedAt } });
  expect(await counts(productId)).toMatchObject({ opened: 0, unopened: 2 });
  expect(await post(actions, { action: "open" })).toBe(oldest!.id);
  await correct((await bottles(productId))[0]!, "reverse-opening", "Selected the wrong drink");
  const emptiedAt = "2025-01-10T18:00:00.000Z";
  expect(await post(actions, { action: "empty", emptiedAt })).toBe(oldest!.id);
  expect((await bottles(productId))[0]).toMatchObject({ openedAt: null, emptiedAt });
  expect(await post(actions, { action: "open" })).toBe(newer!.id);
  expect((await request(actions, "POST", { action: "open" })).status).toBe(409);
  await correct((await bottles(productId))[0]!, "restore", "The sealed bottle was returned");
  expect(await post(actions, { action: "empty" })).toBe(newer!.id);
  expect(await counts(productId)).toMatchObject({ opened: 0, unopened: 1 });
});

integrationTest("stock purchase reductions preserve opened bottles, then remove them only after their activity is resolved", async () => {
  const productId = await register();
  const beer = await register("unit");
  const line = { productId, quantity: 3, netAmountMinor: 30000 };
  const extraLine = { productId, quantity: 3, netAmountMinor: 60000 };
  const beerLine = { productId: beer, quantity: 1, netAmountMinor: 1000, pantPerCanMinor: 100 };
  const arrivedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const key = await post("/stock-purchases", { arrivedAt, lines: [line, extraLine, beerLine] });
  const path = `/stock-purchases/${key}`;
  const readStockPurchase = async () => (await (await request(path)).json()) as StockPurchase;
  const [first, second, third] = (await readStockPurchase()).lines;
  const openedId = await post(`/liquor/${productId}/actions`, { action: "open" });
  const initial = await bottles(productId);
  const opened = initial.find(({ id }) => id === openedId)!;
  await expect(client!`update klokkylen.liquor_bottles set stock_purchase_line_id = ${third!.id}
    where id = ${opened.id}`).rejects.toMatchObject({ constraint_name: "liquor_bottles_matching_stock_purchase_line" });
  const activeLine = opened.stockPurchaseLineId === first!.id ? first! : second!;
  const otherLine = activeLine.id === first!.id ? second! : first!;

  const reduced = { ...activeLine, quantity: 1, netAmountMinor: 12345 };
  const correctStockPurchase = (revision: number, lines: StockPurchase["lines"]) => ({ arrivedAt, revision, lines, reason: "Corrected receipt quantities" });
  const idless = { arrivedAt, revision: 1, reason: "Ambiguous legacy edit", lines: [
    beerLine, { productId, quantity: 1, netAmountMinor: 12345 },
  ] };
  expect((await request(`${path}/corrections`, "POST", idless)).status).toBe(409);
  await post(`${path}/corrections`, correctStockPurchase(1, [third!, otherLine, reduced]));
  const surviving = await bottles(productId);
  expect(surviving.filter(({ stockPurchaseLineId }) => stockPurchaseLineId === activeLine.id)).toMatchObject([
    { id: openedId, costMinor: 12345, openedAt: opened.openedAt },
  ]);
  expect(surviving.filter(({ stockPurchaseLineId }) => stockPurchaseLineId === otherLine.id))
    .toEqual(initial.filter(({ stockPurchaseLineId }) => stockPurchaseLineId === otherLine.id));

  const removal = correctStockPurchase(2, [third!, otherLine]);
  expect((await request(`${path}/corrections`, "POST", removal)).status).toBe(409);
  expect((await readStockPurchase()).revision).toBe(2);
  expect(await bottles(productId)).toEqual(surviving);

  await correct(opened, "reverse-opening", "Opening was recorded in error");
  await post(`${path}/corrections`, removal);
  const removed = (await bottles(productId)).find(({ id }) => id === openedId);
  expect(removed).toMatchObject({
    removedAt: expect.any(String), stockPurchaseId: key, stockPurchaseLineId: null,
    removedStockPurchaseLineId: activeLine.id, origin: "stock-purchase", history: [
    expect.objectContaining({ action: "remove", reason: removal.reason }),
    expect.objectContaining({ action: "reverse-opening" }),
    expect.objectContaining({ action: "open" }),
  ] });
  expect(await counts(productId)).toMatchObject({ opened: 0, unopened: otherLine.quantity });
});


integrationTest("backdated emptying uses eligible bottles and reversing a mistaken opening preserves a real emptying", async () => {
  const productId = await register();
  const actions = `/liquor/${productId}/actions`;
  const line = { productId, quantity: 1, netAmountMinor: 10000 };
  await post("/stock-purchases", { arrivedAt: "2025-01-02T14:00:00Z", lines: [line] });
  await post("/stock-purchases", { arrivedAt: "2025-02-03T14:00:00Z", lines: [line] });
  const [older, newer] = await bottles(productId);
  expect(await post(actions, { action: "open" })).toBe(older!.id);
  expect(await post(actions, { action: "empty", emptiedAt: "2025-03-04T14:00:00Z" })).toBe(newer!.id);
  expect(await post(actions, { action: "empty" })).toBe(older!.id);
  const emptied = (await bottles(productId))[0]!;
  await correct(emptied, "reverse-opening", "The opening was entered by mistake");
  expect((await bottles(productId))[0]).toMatchObject({ openedAt: null, emptiedAt: emptied.emptiedAt });
  expect(await counts(productId)).toMatchObject({ opened: 0, unopened: 0 });
});

integrationTest("reads restored bottle history with legacy attribution and fractional cost", async () => {
  const product = await register();
  await post(`/liquor/${product}/opening-stock`, { opened: 1, unopened: 0, costMinor: 18500 });
  const [bottle] = await bottles(product);
  const previous = { openedAt: null, emptiedAt: null, costMinor: 18500.5 };
  await client!`insert into klokkylen.liquor_bottle_history
    (bottle_id, revision, action, previous, reason, recorded_by)
    values (${bottle!.id}, 1, 'open', ${client!.json(previous)}, null, 'Restored admin')`;
  expect((await bottles(product))[0]?.history).toMatchObject([{
    revision: 1, previous, action: "open", reason: null, recordedBy: "Restored admin", recordedAt: expect.any(String),
  }]);
});
