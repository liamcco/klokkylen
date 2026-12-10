import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { FridgeDrink } from "@klokkylen/contracts/catalogue";
import type { PendingEmptyReport, StockCountSummary } from "@klokkylen/contracts/stock-counts";
import { memberTestApp, testDrink } from "../auth/member-test-app";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
afterAll(async () => client?.end());
const integrationTest = test.skipIf(!client);

async function setup() {
  const { app, signIn } = memberTestApp(client!);
  const admin = await signIn({ admin: true, name: "Admin" });
  const member = await signIn({ name: "Reporter" });
  const other = await signIn({ name: "Another member" });
  const countedAt = new Date(Date.now() - 10_000).toISOString();

  async function count(productId: string, quantity: number, countedAt?: string) {
    const response = await admin.request("/stock-counts", "POST", { items: [{ productId, quantity }], effectiveAt: countedAt, partial: true });
    expect(response.status).toBe(201);
    return response.json();
  }
  async function register() {
    const response = await admin.request("/products", "POST", testDrink());
    expect(response.status).toBe(201);
    const { id } = await response.json();
    const purchase = await admin.request("/stock-purchases", "POST", {
      effectiveAt: new Date(Date.parse(countedAt) - 10_000).toISOString(),
      lines: [{ productId: id, quantity: 8, netAmountMinor: 8000 }],
    });
    expect(purchase.status).toBe(201);
    await count(id, 8, countedAt);
    return id as string;
  }
  const path = (id: string) => `/products/fridge/${id}/empty-report`;
  const resolution = (id: string) => `/reports/${id}/resolution`;
  async function fridge(id: string) {
    return (await (await other.request("/products/fridge")).json() as FridgeDrink[]).find((drink) => drink.id === id);
  }
  async function pending(id: string) {
    const response = await admin.request("/reports");
    expect(response.status).toBe(200);
    return (await response.json() as PendingEmptyReport[]).find((report) => report.productId === id);
  }
  async function listedCount(id: string) {
    const response = await admin.request("/stock-counts");
    expect(response.status).toBe(200);
    return (await response.json() as StockCountSummary[]).find((count) => count.id === id);
  }

  return { app, admin, member, other, register, count, path, resolution, fridge, pending, listedCount };
}

integrationTest("reports a drink once and confirms it through a single attributed stock count", async () => {
  const { app, admin, member, other, register, path, resolution, fridge, pending, listedCount } = await setup();
  const id = await register();

  expect((await app.request("/api" + path(id), { method: "POST" })).status).toBe(401);
  expect((await member.request("/reports")).status).toBe(403);
  const attempts = await Promise.all([member.request(path(id), "POST"), other.request(path(id), "POST")]);
  expect(attempts.map(({ status }) => status).sort()).toEqual([201, 409]);
  const reporter = attempts[0]?.status === 201 ? "Reporter" : "Another member";
  expect(await fridge(id)).toMatchObject({ availability: "Sold out", reportedEmpty: true });
  expect(await fridge(id)).not.toHaveProperty("reportedBy");
  const report = await pending(id);
  expect(report).toMatchObject({ reportedBy: reporter });
  expect((await member.request(resolution(report!.id), "POST", { decision: "confirmed" })).status).toBe(403);
  const otherCount = () => admin.request(resolution(report!.id), "POST", { decision: "confirmed" });
  const decisions = await Promise.all([otherCount(), otherCount()]);
  expect(decisions.map(({ status }) => status).sort()).toEqual([201, 409]);
  const { id: countId } = await decisions.find(({ status }) => status === 201)!.json();
  expect(await listedCount(countId)).toMatchObject({ fromReport: true });
  expect(await (await admin.request(`/stock-counts/${countId}`)).json()).toMatchObject({
    savedBy: "Admin",
    partial: true,
    report: { reportedBy: reporter, decision: "confirmed", resolvedQuantity: 0, productId: id },
    items: [{ productId: id, quantity: 0, expectedQuantity: 8, difference: -8 }],
  });
  expect(await pending(id)).toBeUndefined();
  expect(await fridge(id)).toMatchObject({ availability: "Sold out", reportedEmpty: false });
});

integrationTest("saves a resolution as a partial count of the reported drink alone, which can be voided", async () => {
  const { admin, member, register, path, resolution, fridge, pending, listedCount } = await setup();
  const id = await register();
  const untouched = await register();
  expect((await member.request(path(id), "POST")).status).toBe(201);
  const report = await pending(id);

  const resolved = await admin.request(resolution(report!.id), "POST", { decision: "confirmed" });
  expect(resolved.status).toBe(201);
  const { id: countId } = await resolved.json();
  expect(await (await admin.request(`/stock-counts/${countId}`)).json()).toMatchObject({
    status: "saved", partial: true, items: [{ productId: id, quantity: 0 }],
    movements: [{ productId: id, quantity: -8, balanceBefore: 8, balanceAfter: 0 }],
  });
  expect(await fridge(id)).toMatchObject({ availability: "Sold out", reportedEmpty: false });
  expect(await fridge(untouched)).toMatchObject({ availability: "In stock", reportedEmpty: false });

  const voided = await admin.request(`/records/${countId}/void`, "POST", { reason: "Hittade en back i förrådet" });
  expect(voided.status).toBe(200);
  expect(await listedCount(countId)).toMatchObject({ status: "void", fromReport: true });
  expect(await (await admin.request(`/stock-counts/${countId}`)).json()).toMatchObject({
    status: "void", voidReason: "Hittade en back i förrådet", report: { decision: "confirmed" },
  });
  expect(await fridge(id)).toMatchObject({ availability: "In stock", reportedEmpty: false });
  expect(await pending(id)).toBeUndefined();
});

integrationTest("returns the original partial count when an Empty report resolution is retried", async () => {
  const { admin, member, register, path, resolution, pending, listedCount, fridge } = await setup();
  const id = await register();
  expect((await member.request(path(id), "POST")).status).toBe(201);
  const report = await pending(id);
  const headers = { "Idempotency-Key": crypto.randomUUID() };
  const resolve = (quantity: number) =>
    admin.request(resolution(report!.id), "POST", { decision: "denied", quantity }, headers);

  const original = await resolve(3);
  expect(original.status).toBe(201);
  const saved = await original.json();
  const retried = await resolve(3);
  expect(retried.status).toBe(201);
  expect(await retried.json()).toEqual(saved);
  const conflict = await resolve(4);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ code: "OPERATION_KEY_CONFLICT" });
  expect(await listedCount(saved.id)).toMatchObject({ status: "saved", partial: true, fromReport: true });
  expect(await fridge(id)).toMatchObject({ availability: "Low stock", reportedEmpty: false });
});

integrationTest("preserves report decisions and supersedes pending reports with their stock record", async () => {
  const { admin, member, register, count, path, resolution, fridge, pending, listedCount } = await setup();
  const id = await register();
  const unrelated = await register();
  expect((await member.request(path(id), "POST")).status).toBe(201);
  const report = await pending(id);
  for (const quantity of [undefined, 0, -1, 1.5]) {
    expect((await admin.request(resolution(report!.id), "POST", { decision: "denied", quantity })).status).toBe(400);
  }
  await count(unrelated, 0);
  await count(id, 6, new Date(Date.now() - 1000).toISOString());
  expect(await pending(id)).toMatchObject({ id: report!.id });

  const denied = await admin.request(resolution(report!.id), "POST", { decision: "denied", quantity: 3 });
  expect(denied.status).toBe(201);
  const { id: countId } = await denied.json();
  expect(await listedCount(countId)).toMatchObject({ fromReport: true });
  expect(await (await admin.request(`/stock-counts/${countId}`)).json()).toMatchObject({
    report: { decision: "denied" },
    items: [{ productId: id, quantity: 3, expectedQuantity: 6, difference: -3 }],
  });
  expect(await fridge(id)).toMatchObject({ availability: "Low stock", reportedEmpty: false });

  expect((await member.request(path(id), "POST")).status).toBe(201);
  const pendingRestock = await pending(id);
  const restock = await admin.request("/stock-purchases", "POST", {
    effectiveAt: new Date(pendingRestock!.reportedAt).toISOString(),
    lines: [{ productId: id, quantity: 5, netAmountMinor: 5000 }],
  });
  expect(restock.status).toBe(201);
  const { id: stockPurchaseId } = await restock.json();
  const [supersededByPurchase] = await client!`select superseded_at, superseded_by_stock_purchase_id, decision
    from klokkylen.empty_reports where id = ${pendingRestock!.id}`;
  expect(supersededByPurchase).toMatchObject({
    superseded_at: expect.any(Date), superseded_by_stock_purchase_id: stockPurchaseId, decision: null,
  });
  expect(await pending(id)).toBeUndefined();
  expect(await fridge(id)).toMatchObject({ availability: "In stock", reportedEmpty: false });

  expect((await member.request(path(id), "POST")).status).toBe(201);
  const pendingCount = await pending(id);
  const { id: supersedingCountId } = await count(id, 0);
  expect(await listedCount(supersedingCountId)).toMatchObject({ fromReport: false });
  const [supersededByCount] = await client!`select superseded_at, superseded_by_count_id, decision
    from klokkylen.empty_reports where id = ${pendingCount!.id}`;
  expect(supersededByCount).toMatchObject({
    superseded_at: expect.any(Date), superseded_by_count_id: supersedingCountId, decision: null,
  });
  const eventsPath = `/history/events?kind=report-superseded&productId=${id}`;
  expect((await member.request(eventsPath)).status).toBe(403);
  const events = await admin.request(eventsPath);
  expect(events.status).toBe(200);
  expect(await events.json()).toMatchObject({ events: [
    { id: pendingCount!.id, actorName: "Admin", report: {
      reportedBy: "Reporter", source: { kind: "count", id: supersedingCountId, withdrawn: false },
    } },
    { id: pendingRestock!.id, actorName: "Admin", report: {
      reportedBy: "Reporter", source: { kind: "stock-purchase", id: stockPurchaseId, withdrawn: false },
    } },
  ] });
  expect(await pending(id)).toBeUndefined();
  expect(await fridge(id)).toMatchObject({ reportedEmpty: false });
});
