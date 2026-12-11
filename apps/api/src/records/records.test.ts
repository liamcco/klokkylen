import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { FridgeDrink } from "@klokkylen/contracts/catalogue";
import { isRecordDetail, isRecordList } from "@klokkylen/contracts/ledger-wire";
import type { VoidedRecord } from "@klokkylen/contracts/ledger";
import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";
import { createApp } from "../app";
import { memberTestApp } from "../auth/member-test-app";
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

async function register() {
  const response = await request("/products", "POST", {
    name: "Void and backdate beer " + crypto.randomUUID(), kind: "unit", container: "can", shelf: "beer", barcodes: [],
    initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
  });
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}

async function availability(productId: string) {
  const member = await memberTestApp(client!).signIn();
  const response = await member.request("/products/fridge");
  expect(response.status).toBe(200);
  return (await response.json() as FridgeDrink[]).find(({ id }) => id === productId)?.availability;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const daysAgo = (days: number) => minutesAgo(days * 24 * 60);

async function savePurchase(productId: string, effectiveAt: string, quantity: number, netAmountMinor: number, extra = {}) {
  const response = await request("/stock-purchases", "POST", {
    effectiveAt, lines: [{ productId, quantity, netAmountMinor }], ...extra,
  });
  expect(response.status).toBe(201);
  return await response.json() as StockPurchase;
}

async function stockPurchase(id: string) {
  const response = await request(`/stock-purchases/${id}`);
  expect(response.status).toBe(200);
  return await response.json() as StockPurchase;
}

function voidRecord(id: string, body: unknown, key?: string) {
  return request(`/records/${id}/void`, "POST", body, key);
}

integrationTest("voiding an Inköp reverses its effect on balances and average cost and keeps it visible", async () => {
  const beer = await register();
  const first = await savePurchase(beer, minutesAgo(30), 10, 8000);
  const second = await savePurchase(beer, minutesAgo(20), 2, 2800);
  expect(second.movements).toMatchObject([{ balanceBefore: 10, balanceAfter: 12, averageCostAfterMinor: 900 }]);
  expect(await availability(beer)).toBe("In stock");

  const voided = await voidRecord(first.id, { reason: "Wrong receipt" });
  expect(voided.status).toBe(200);
  expect(await voided.json() as VoidedRecord).toMatchObject({
    id: first.id, kind: "stock-purchase", status: "void", voidReason: "Wrong receipt",
  });

  expect((await stockPurchase(second.id)).movements)
    .toMatchObject([{ quantity: 2, balanceBefore: 0, balanceAfter: 2, averageCostAfterMinor: 1400 }]);
  const kept = await stockPurchase(first.id);
  expect(kept).toMatchObject({
    status: "void", voidReason: "Wrong receipt", lines: [{ productId: beer, quantity: 10, netAmountMinor: 8000 }], movements: [],
  });
  expect(Date.parse(kept.voidedAt!)).toBeGreaterThan(Date.parse(kept.recordedAt));
  expect(await availability(beer)).toBe("Low stock");
});

integrationTest("the record log shows movements, filters by drink, and retains voided records", async () => {
  const beer = await register();
  const other = await register();
  const saved = await savePurchase(beer, minutesAgo(5), 4, 4000, { supplier: { name: "Record log supplier" } });
  await savePurchase(other, minutesAgo(4), 2, 2000);
  const list = await request(`/records?productId=${beer}&kind=stock-purchase&status=saved`);
  expect(list.status).toBe(200);
  const listed = await list.json();
  expect(isRecordList(listed)).toBe(true);
  expect(listed).toMatchObject([{ id: saved.id, kind: "stock-purchase", status: "saved", effectiveAt: saved.effectiveAt, recordedAt: saved.recordedAt, supplierName: "Record log supplier" }]);
  const detail = await request(`/records/${saved.id}`);
  expect(detail.status).toBe(200);
  const data = await detail.json();
  expect(isRecordDetail(data)).toBe(true);
  expect(data).toMatchObject({ id: saved.id, supplierName: "Record log supplier", movements: [{ productId: beer, quantity: 4, balanceBefore: 0, balanceAfter: 4 }] });
  expect((await voidRecord(saved.id, { reason: "Duplicate" })).status).toBe(200);
  const voidDetail = await request(`/records/${saved.id}`);
  expect(await voidDetail.json()).toMatchObject({ movements: [{ productId: beer, quantity: 4, balanceBefore: 0, balanceAfter: 4 }] });
  const voided = await request(`/records?productId=${beer}&status=void`);
  expect(await voided.json()).toMatchObject([{ id: saved.id, status: "void", voidReason: "Duplicate", supplierName: "Record log supplier" }]);
});

integrationTest("a backdated Inköp recalculates the later running balances and costs of the drinks it touches", async () => {
  const beer = await register();
  const other = await register();
  const first = await savePurchase(beer, minutesAgo(10), 10, 10000);
  const second = await savePurchase(beer, minutesAgo(5), 20, 32000);
  const untouched = await savePurchase(other, minutesAgo(5), 3, 3000);
  expect(second.movements).toMatchObject([{ balanceBefore: 10, balanceAfter: 30, averageCostAfterMinor: 1400 }]);

  const backdated = await savePurchase(beer, minutesAgo(20), 10, 4000);
  expect(backdated.movements).toMatchObject([{ balanceBefore: 0, balanceAfter: 10, averageCostAfterMinor: 400 }]);
  expect((await stockPurchase(first.id)).movements)
    .toMatchObject([{ quantity: 10, balanceBefore: 10, balanceAfter: 20, averageCostAfterMinor: 700 }]);
  expect((await stockPurchase(second.id)).movements)
    .toMatchObject([{ quantity: 20, balanceBefore: 20, balanceAfter: 40, averageCostAfterMinor: 1150 }]);
  expect((await stockPurchase(untouched.id)).movements).toMatchObject([{ balanceBefore: 0, balanceAfter: 3 }]);

  const sameTime = await savePurchase(beer, first.effectiveAt, 1, 700);
  expect(sameTime.movements).toMatchObject([{ balanceBefore: 20, balanceAfter: 21, averageCostAfterMinor: 700 }]);
  expect((await stockPurchase(second.id)).movements).toMatchObject([{ balanceBefore: 21, balanceAfter: 41 }]);
  expect(await availability(beer)).toBe("In stock");
});

integrationTest("voiding without a reason, or backdating more than 7 days without one, is rejected", async () => {
  const beer = await register();
  const recent = await savePurchase(beer, daysAgo(6), 2, 2000);
  expect(recent.backdatingReason).toBeNull();

  const old = { effectiveAt: daysAgo(8), lines: [{ productId: beer, quantity: 1, netAmountMinor: 1000 }] };
  for (const backdatingReason of [undefined, " "]) {
    const rejected = await request("/stock-purchases", "POST", { ...old, backdatingReason });
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({ code: "REASON_REQUIRED" });
  }
  const explained = await savePurchase(beer, old.effectiveAt, 1, 1000, { backdatingReason: "Receipt found in a drawer" });
  expect(explained).toMatchObject({ backdatingReason: "Receipt found in a drawer" });
  expect((await stockPurchase(recent.id)).movements).toMatchObject([{ balanceBefore: 1, balanceAfter: 3 }]);

  for (const body of [{}, { reason: "" }, { reason: "   " }]) {
    const rejected = await voidRecord(recent.id, body);
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({ code: "REASON_REQUIRED" });
  }
  expect((await voidRecord(recent.id, { reason: "x".repeat(501) })).status).toBe(400);
  expect((await stockPurchase(recent.id)).status).toBe("saved");
});

integrationTest("a retried void returns the original result and a second void is refused", async () => {
  const beer = await register();
  const saved = await savePurchase(beer, minutesAgo(3), 4, 4000);
  const key = crypto.randomUUID();
  const [original, retry] = await Promise.all([
    voidRecord(saved.id, { reason: "Duplicate" }, key), voidRecord(saved.id, { reason: "Duplicate" }, key),
  ]);
  expect([original!.status, retry!.status]).toEqual([200, 200]);
  expect(await retry!.json()).toEqual(await original!.json());

  const again = await voidRecord(saved.id, { reason: "Duplicate" });
  expect(again.status).toBe(409);
  expect(await again.json()).toMatchObject({ code: "RECORD_ALREADY_VOID" });
  expect((await voidRecord(crypto.randomUUID(), { reason: "Missing" })).status).toBe(404);
  expect(await availability(beer)).toBe("Sold out");
});

integrationTest("the log includes all record kinds and the removed event endpoints return 404", async () => {
  const kinds = ["stock-purchase", "stock-count", "waste", "representation", "bottle-opening", "bottle-emptying", "price", "sale"] as const;
  const ids: string[] = [];
  for (const kind of kinds) {
    const rows = await client!`insert into klokkylen.records (kind, effective_at, recorded_at, waste_reason)
      values (${kind}, now() - interval '1 hour', now(), ${kind === "waste" ? "broken" : null}) returning id`;
    ids.push(rows[0]!.id);
  }
  const response = await request("/records");
  expect(response.status).toBe(200);
  const list = await response.json();
  expect(isRecordList(list)).toBe(true);
  for (const [index, id] of ids.entries()) {
    expect(list.find((item: { id: string }) => item.id === id)).toMatchObject({ kind: kinds[index], effectiveAt: expect.any(String), recordedAt: expect.any(String) });
  }
  expect((await request("/history/events")).status).toBe(404);
  expect((await request("/history/events/actors")).status).toBe(404);
});

integrationTest("price records display the Oslo effective day independently of when they are recorded", async () => {
  const product = await register();
  const response = await request(`/products/${product}/prices`, "POST", { effectiveDate: "2099-07-01", amountMinor: 3500 });
  expect(response.status).toBe(201);
  const { id } = await response.json();
  const detail = await (await request(`/records/${id}`)).json();
  expect(isRecordDetail(detail)).toBe(true);
  expect(detail.price).toEqual({ productId: product, amountMinor: 3500, effectiveDate: "2099-07-01" });
  expect((await voidRecord(id, { reason: "Wrong price" })).status).toBe(200);
  expect(await (await request(`/records/${id}`)).json()).toMatchObject({ status: "void", voidReason: "Wrong price", price: detail.price });
  const replacement = await request(`/products/${product}/prices`, "POST", detail.price);
  expect(replacement.status).toBe(201);
  const replacementId = (await replacement.json()).id;
  expect(replacementId).not.toBe(id);
  expect(await (await request(`/records/${replacementId}`)).json()).toMatchObject({ status: "saved", price: detail.price });
  const filtered = await (await request(`/records?productId=${product}&kind=price`)).json();
  expect(filtered.some((record: { id: string }) => record.id === id)).toBe(true);
  expect(new Date(detail.effectiveAt).toISOString()).toBe("2099-06-30T22:00:00.000Z");
  expect(Date.parse(detail.recordedAt)).toBeLessThan(Date.parse(detail.effectiveAt));
  const listed = await (await request("/records?kind=price")).json();
  expect(listed.find((record: { id: string }) => record.id === id)).toMatchObject({ effectiveAt: detail.effectiveAt });
});
