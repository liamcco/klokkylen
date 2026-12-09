import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { FridgeDrink } from "@klokkylen/contracts/catalogue";
import type { PendingEmptyReport } from "@klokkylen/contracts/stock-counts";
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
    const response = await admin.request("/stock-counts", "POST", { items: [{ productId, quantity }], countedAt });
    expect(response.status).toBe(201);
    return response.json();
  }
  async function register() {
    const response = await admin.request("/products", "POST", testDrink());
    expect(response.status).toBe(201);
    const { id } = await response.json();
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

  return { app, admin, member, other, register, count, path, resolution, fridge, pending };
}

integrationTest("reports a drink once and confirms it through a single attributed stock count", async () => {
  const { app, admin, member, other, register, path, resolution, fridge, pending } = await setup();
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
  expect(await (await admin.request(`/stock-counts/${countId}`)).json()).toMatchObject({
    savedBy: "Admin",
    report: { reportedBy: reporter, decision: "confirmed" },
    items: [{ productId: id, quantity: 0, inferredSales: 8 }],
  });
  expect(await pending(id)).toBeUndefined();
  expect(await fridge(id)).toMatchObject({ availability: "Sold out", reportedEmpty: false });
  expect((await member.request(path(id), "POST")).status).toBe(409);
});

integrationTest("requires a positive count to deny and clears pending reports when newer inventory settles them", async () => {
  const { admin, member, register, count, path, resolution, fridge, pending } = await setup();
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
  expect(await (await admin.request(`/stock-counts/${countId}`)).json()).toMatchObject({
    report: { decision: "denied" },
    items: [{ productId: id, quantity: 3, inferredSales: 3 }],
  });
  expect(await fridge(id)).toMatchObject({ availability: "Low stock", reportedEmpty: false });

  expect((await member.request(path(id), "POST")).status).toBe(201);
  const pendingRestock = await pending(id);
  const restock = await admin.request("/stock-purchases", "POST", {
    arrivedAt: new Date(pendingRestock!.reportedAt).toISOString(),
    lines: [{ productId: id, quantity: 5, netAmountMinor: 5000 }],
  });
  expect(restock.status).toBe(201);
  expect(await pending(id)).toBeUndefined();
  expect(await fridge(id)).toMatchObject({ availability: "In stock", reportedEmpty: false });

  expect((await member.request(path(id), "POST")).status).toBe(201);
  await count(id, 0);
  expect(await pending(id)).toBeUndefined();
  expect(await fridge(id)).toMatchObject({ availability: "Sold out", reportedEmpty: false });
});
