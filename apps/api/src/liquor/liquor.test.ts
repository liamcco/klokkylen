import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { BottleActionResult, LiquorBottle, LiquorProduct } from "@klokkylen/contracts/liquor";
import { isBottleActionResult, isLiquorProductDetail, isLiquorProductList } from "@klokkylen/contracts/liquor-wire";
import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";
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

async function register(kind: "liquor" | "unit" = "liquor") {
  const response = await request("/products", "POST", {
    name: "Bottle test " + crypto.randomUUID(), kind, barcodes: [],
    ...(kind === "unit" ? { container: "can", shelf: "beer" } : { volumeMl: 700, alcoholByVolume: 40 }),
    initialPrice: { amountMinor: 0, effectiveDate: "2025-01-01" },
  });
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function buy(productId: string, quantity: number, netAmountMinor: number, effectiveAt = minutesAgo(10)) {
  const response = await request("/stock-purchases", "POST", { effectiveAt, lines: [{ productId, quantity, netAmountMinor }] });
  expect(response.status).toBe(201);
  return await response.json() as StockPurchase;
}

async function liquorProduct(id: string) {
  const response = await request("/liquor");
  expect(response.status).toBe(200);
  const list = await response.json();
  expect(isLiquorProductList(list)).toBe(true);
  return (list as LiquorProduct[]).find((product) => product.id === id);
}

async function bottles(id: string) {
  const response = await request(`/liquor/${id}`);
  expect(response.status).toBe(200);
  const detail = await response.json();
  expect(isLiquorProductDetail(detail)).toBe(true);
  return (detail as { bottles: LiquorBottle[] }).bottles;
}

async function act(bottle: LiquorBottle, action: "opening" | "emptying", body: object = {}, key?: string) {
  const response = await request(`/liquor/bottles/${bottle.id}/${action}`, "POST", body, key);
  const result = await response.json();
  if (response.status === 201) expect(isBottleActionResult(result)).toBe(true);
  return { status: response.status, result: result as BottleActionResult & { code?: string } };
}

function voidRecord(id: string) {
  return request(`/records/${id}/void`, "POST", { reason: "Pressed the wrong bottle" });
}

integrationTest("a voided bottle action retains its bottle and can be entered again at the original time", async () => {
  const product = await register();
  await buy(product, 2, 40000);
  const stock = await bottles(product);
  for (const [index, action] of (["opening", "emptying"] as const).entries()) {
    const bottle = stock[index]!;
    const effectiveAt = minutesAgo(2);
    const original = await act(bottle, action, { effectiveAt });
    expect(original.status).toBe(201);
    expect((await voidRecord(original.result.id)).status).toBe(200);
    const detail = await (await request(`/records/${original.result.id}`)).json();
    expect(detail).toMatchObject({ status: "void", voidReason: "Pressed the wrong bottle", effectiveAt,
      bottleAction: { productId: product, bottleId: bottle.id } });
    const listed = await (await request(`/records?productId=${product}&status=void`)).json();
    expect(listed.some((row: { id: string }) => row.id === original.result.id)).toBe(true);
    const replacement = await act(bottle, action, { effectiveAt: detail.effectiveAt });
    expect(replacement.status).toBe(201);
    expect(replacement.result.id).not.toBe(original.result.id);
    expect(replacement.result.bottle).toMatchObject({ id: bottle.id, status: action === "opening" ? "opened" : "empty" });
    expect(await (await request(`/records/${original.result.id}`)).json()).toMatchObject({ status: "void", voidReason: "Pressed the wrong bottle" });
  }
});

integrationTest("an Inköp of 2 bottles of a 70 cl product creates 2 bottles of 700 ml, each at its own cost", async () => {
  const gin = await register();
  const purchase = await buy(gin, 2, 59800);
  expect(purchase.movements).toEqual([
    expect.objectContaining({ productId: gin, quantity: 700, unitCostMinor: 29900 / 700, balanceBefore: 0, balanceAfter: 700 }),
    expect.objectContaining({ productId: gin, quantity: 700, unitCostMinor: 29900 / 700, balanceBefore: 700, balanceAfter: 1400 }),
  ]);
  await buy(gin, 1, 35000);

  const stock = await bottles(gin);
  expect(stock.map(({ volumeMl, remainingMl, costMinor, status }) => ({ volumeMl, remainingMl, costMinor, status }))).toEqual([
    { volumeMl: 700, remainingMl: 700, costMinor: 29900, status: "unopened" },
    { volumeMl: 700, remainingMl: 700, costMinor: 29900, status: "unopened" },
    { volumeMl: 700, remainingMl: 700, costMinor: 35000, status: "unopened" },
  ]);
  expect(new Set(purchase.movements.map(({ bottleId }) => bottleId))).toEqual(new Set(stock.slice(0, 2).map(({ id }) => id)));
  expect(stock[0]).toMatchObject({ stockPurchaseId: purchase.id, arrivedAt: purchase.effectiveAt, openingId: null, emptyingId: null });
  expect(await liquorProduct(gin)).toMatchObject({ remainingMl: 2100, opened: 0, unopened: 3, hasPastStock: false, volumeMl: 700 });
});

integrationTest("Töm brings a bottle to 0 ml and voiding it restores the remaining volume", async () => {
  const rum = await register();
  await buy(rum, 2, 40000);
  const [first] = await bottles(rum);

  const emptied = await act(first!, "emptying");
  expect(emptied.status).toBe(201);
  expect(emptied.result).toMatchObject({ kind: "bottle-emptying", bottle: { id: first!.id, remainingMl: 0, status: "empty" } });
  expect(await liquorProduct(rum)).toMatchObject({ remainingMl: 700, unopened: 1, hasPastStock: true });
  expect(await act(first!, "emptying")).toMatchObject({ status: 409, result: { code: "BOTTLE_EMPTY" } });

  expect((await bottles(rum))[0]).toMatchObject({ status: "empty", emptyingId: emptied.result.id });
  expect((await voidRecord(emptied.result.id)).status).toBe(200);
  expect((await bottles(rum))[0]).toMatchObject({ remainingMl: 700, status: "unopened", emptyingId: null });
  expect(await liquorProduct(rum)).toMatchObject({ remainingMl: 1400, unopened: 2, hasPastStock: false });
});

integrationTest("Öppna sets opened without changing stock and voiding it clears the status", async () => {
  const vodka = await register();
  await buy(vodka, 1, 20000);
  const [bottle] = await bottles(vodka);

  const opened = await act(bottle!, "opening");
  expect(opened).toMatchObject({ status: 201, result: { kind: "bottle-opening", bottle: { status: "opened", remainingMl: 700 } } });
  expect(opened.result.bottle.openedAt).not.toBeNull();
  expect(await liquorProduct(vodka)).toMatchObject({ remainingMl: 700, opened: 1, unopened: 0 });
  expect(await act(bottle!, "opening")).toMatchObject({ status: 409, result: { code: "BOTTLE_ALREADY_OPENED" } });

  expect((await voidRecord(opened.result.id)).status).toBe(200);
  expect((await bottles(vodka))[0]).toMatchObject({ status: "unopened", openedAt: null, openingId: null, remainingMl: 700 });
  expect(await liquorProduct(vodka)).toMatchObject({ opened: 0, unopened: 1 });
  expect((await act(bottle!, "opening")).status).toBe(201);
});

integrationTest("a retried Töm returns the original result and posts once", async () => {
  const whisky = await register();
  await buy(whisky, 1, 50000);
  const [bottle] = await bottles(whisky);
  const key = crypto.randomUUID();
  const first = await act(bottle!, "emptying", {}, key);
  const retry = await act(bottle!, "emptying", {}, key);
  expect([first.status, retry.status]).toEqual([201, 201]);
  expect(retry.result).toEqual(first.result);
  expect((await act(bottle!, "opening", {}, key)).status).toBe(409);
});

integrationTest("Töm takes a backdated time, needs liquor in the bottle then, and voiding the Inköp removes its bottles", async () => {
  const brandy = await register();
  const purchase = await buy(brandy, 1, 30000, minutesAgo(60));
  const [bottle] = await bottles(brandy);
  expect(await act(bottle!, "emptying", { effectiveAt: minutesAgo(90) })).toMatchObject({ status: 409, result: { code: "BOTTLE_EMPTY" } });
  const emptied = await act(bottle!, "emptying", { effectiveAt: minutesAgo(30) });
  expect(emptied.status).toBe(201);

  // A backdated second bottle doesn't change the first one, which stays empty.
  await buy(brandy, 1, 30000, minutesAgo(45));
  expect(await liquorProduct(brandy)).toMatchObject({ remainingMl: 700, unopened: 1 });

  expect((await voidRecord(purchase.id)).status).toBe(200);
  expect((await bottles(brandy)).map(({ costMinor, remainingMl }) => [costMinor, remainingMl])).toEqual([[30000, 700]]);
  expect(await liquorProduct(brandy)).toMatchObject({ remainingMl: 700, hasPastStock: false });
});

integrationTest("Sprit lists liquor only and refuses actions on unknown bottles", async () => {
  const beer = await register("unit");
  expect((await request(`/liquor/${beer}`)).status).toBe(404);
  expect(await liquorProduct(beer)).toBeUndefined();
  expect((await request(`/liquor/bottles/${crypto.randomUUID()}/opening`, "POST", {})).status).toBe(404);
  expect((await request(`/liquor/bottles/${crypto.randomUUID()}/emptying`, "POST", { effectiveAt: "yesterday" })).status).toBe(400);
});

integrationTest("bottle actions validate and clamp the effective time before checking the bottle", async () => {
  const gin = await register();
  await buy(gin, 1, 20000);
  const [bottle] = await bottles(gin);
  const opened = await act(bottle!, "opening", { effectiveAt: minutesAgo(-4) });
  expect(opened.status).toBe(201);
  const record = await (await request(`/records/${opened.result.id}`)).json();
  expect(record.effectiveAt).toBe(record.recordedAt);
  expect(new Date(opened.result.bottle.openedAt!).toISOString()).toBe(new Date(record.recordedAt).toISOString());
  expect(await act(bottle!, "opening", { effectiveAt: minutesAgo(-6) }))
    .toMatchObject({ status: 400, result: { code: "FUTURE_EFFECTIVE_TIME" } });
});
