import { afterAll, beforeEach, expect, test } from "bun:test";
import postgres from "postgres";
import { memberTestApp } from "../auth/member-test-app";
import { createApp } from "../app";

const databaseUrl = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl) : undefined;
const app = createApp(client, {
  resolveViewer: async (request) => ({
    accountId: null, name: request.get("X-Test-Admin") ?? "Anna", adminAccess: async () => "granted",
  }),
});
const integrationTest = test.skipIf(!client);
afterAll(async () => client?.end());
beforeEach(async () => { if (client) await client`delete from klokkylen.stock_count_draft`; });

function request(path: string, method = "GET", body?: unknown, name = "Anna", key?: string) {
  return app.request("/api" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Test-Admin": name, ...(key && { "Idempotency-Key": key }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const draftPath = "/stock-counts/draft";

integrationTest("simultaneous starts join the same stock count draft", async () => {
  const responses = await Promise.all([
    request(draftPath, "POST", { editorId: crypto.randomUUID() }),
    request(draftPath, "POST", { editorId: crypto.randomUUID() }, "Bo"),
  ]);
  expect(responses.map(({ status }) => status)).toEqual([200, 200]);
  const [anna, bo] = await Promise.all(responses.map((response) => response.json()));
  expect(anna).toMatchObject({ id: bo.id, state: "active", items: [] });
  expect((await request(draftPath + "/" + anna.id, "DELETE")).status).toBe(200);
});

async function beer() {
  const response = await request("/products", "POST", {
    name: "Draft beer " + crypto.randomUUID(), kind: "unit", container: "can", shelf: "beer",
    barcodes: [], initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
  });
  expect(response.status).toBe(201);
  return (await response.json()).id as string;
}

async function startDraft(editorId = crypto.randomUUID()) {
  const response = await request(draftPath, "POST", { editorId });
  expect(response.status).toBe(200);
  const draft = await response.json();
  expect(draft.state).toBe("active");
  return { path: draftPath + "/" + draft.id, editorId };
}

integrationTest("scans return the current attributed row and row conflicts preserve another editor's count", async () => {
  const { path, editorId } = await startDraft();
  const otherEditor = crypto.randomUUID();
  const [first, second] = await Promise.all([beer(), beer()]);
  const firstPath = path + "/items/" + first;
  const secondPath = path + "/items/" + second;
  const scan = await request(firstPath, "POST", { action: "add", editorId });
  expect(scan.status).toBe(200);
  const { items: [row] } = await scan.json();
  expect(row).toMatchObject({ productId: first, quantity: null, changedBy: "Anna" });
  const openedSecond = await (await request(secondPath, "POST", { action: "add", editorId: otherEditor }, "Bo")).json();
  const secondRow = openedSecond.items.find(({ productId }: { productId: string }) => productId === second);
  const edit = { action: "update", quantity: 12, revision: row.revision, editorId };
  expect((await request(firstPath, "POST", edit)).status).toBe(200);
  expect((await request(secondPath, "POST", { ...edit, revision: secondRow.revision, editorId: otherEditor }, "Bo")).status).toBe(200);
  const repeated = await (await request(firstPath, "POST", { action: "add", editorId: otherEditor }, "Bo")).json();
  expect(repeated.items).toContainEqual(expect.objectContaining({ productId: first, quantity: 12, countedBy: "Anna" }));
  const stale = await request(firstPath, "POST", { ...edit, quantity: 8, editorId: otherEditor }, "Bo");
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ code: "DRAFT_CHANGED" });
  expect((await request(path, "DELETE")).status).toBe(200);
});

integrationTest("finish saves immediately at server time and undo reopens the same draft", async () => {
  const { path, editorId } = await startDraft();
  const productId = await beer();
  const itemPath = path + "/items/" + productId;
  const { items: [row] } = await (await request(itemPath, "POST", { action: "add", editorId })).json();
  const { revision } = await (await request(itemPath, "POST", { action: "update", revision: row.revision, quantity: 12, editorId })).json();
  const before = Date.now();
  const key = crypto.randomUUID();
  const finish = { editorId, revision, partial: true };
  const result = await request(path + "/finish", "POST", finish, "Anna", key);
  expect(result.status).toBe(201);
  const saved = await result.json();
  const replay = await request(path + "/finish", "POST", finish, "Anna", key);
  expect(replay.status).toBe(201);
  expect(await replay.json()).toEqual(saved);
  expect(saved.countedAt).toBe(saved.savedAt);
  expect(Date.parse(saved.countedAt)).toBeGreaterThanOrEqual(before - 10);
  expect((await request("/stock-counts/" + saved.id)).status).toBe(200);
  const undone = await request(path + "/undo", "POST");
  expect(undone.status).toBe(200);
  expect(await undone.json()).toMatchObject({ state: "active", items: [{ productId, quantity: 12 }] });
  expect((await request("/stock-counts/" + saved.id)).status).toBe(404);
  expect((await request(path, "DELETE")).status).toBe(200);
});

integrationTest("full finish checks uncounted drinks and asks for confirmation when purchases arrive during counting", async () => {
  const { path, editorId } = await startDraft();
  const [counted, missing] = await Promise.all([beer(), beer()]);
  const past = new Date(Date.now() - 60_000).toISOString();
  expect((await request("/stock-counts", "POST", {
    countedAt: past, items: [{ productId: missing, quantity: 5 }],
  })).status).toBe(201);
  const { revision } = await (await request(path + "/items/" + counted, "POST", {
    action: "update", editorId, revision: null, quantity: 4,
  })).json();
  const firstReview = await (await request(path + "/review", "POST", { editorId })).json();
  expect(firstReview.zeroCheck).toContainEqual(expect.objectContaining({ id: missing, expectedStock: 5 }));
  expect(firstReview.purchaseProducts).toEqual([]);
  expect((await request(path + "/finish", "POST", { editorId, revision, partial: false })).status).toBe(409);

  await Bun.sleep(20);
  const purchase = await request("/stock-purchases", "POST", {
    effectiveAt: past, lines: [{ productId: counted, quantity: 2, netAmountMinor: 100 }],
  });
  expect(purchase.status, await purchase.clone().text()).toBe(201);
  const partialReview = await (await request(path + "/review", "POST", { editorId, partial: true })).json();
  expect(partialReview.purchaseProducts).toEqual([counted]);
  expect((await request(path + "/finish", "POST", { editorId, revision, partial: true })).status).toBe(409);
  const saved = await request(path + "/finish", "POST", {
    editorId, revision, partial: true, purchaseToken: partialReview.purchaseToken,
  });
  expect(saved.status).toBe(201);
  expect((await request(path + "/undo", "POST")).status).toBe(200);
  expect((await request(path, "DELETE")).status).toBe(200);
});

integrationTest("an editor can finish an expired draft and a newcomer can discard it", async () => {
  const { path, editorId } = await startDraft();
  // Age only the draft to reach the cutoff without leaving an editor disconnected.
  await client!`update klokkylen.stock_count_draft set opened_at = now() - interval '61 minutes'`;
  const newcomer = crypto.randomUUID();
  expect(await (await request(draftPath)).json()).toMatchObject({ state: "expired", activeEditors: 1 });
  expect(await (await request(path + "/join", "POST", { editorId: newcomer }, "Bo")).json()).toMatchObject({ state: "expired" });
  const productId = await beer();
  expect((await request(path + "/items/" + productId, "POST", { action: "add", editorId: newcomer }, "Bo")).status).toBe(409);
  expect((await request(path + "/items/" + productId, "POST", { action: "add", editorId })).status).toBe(200);
  expect((await request(path, "DELETE", undefined, "Bo")).status).toBe(200);
  expect((await request(path + "/join", "POST", { editorId })).status).toBe(409);
});

integrationTest("undo restores an empty report and leaves backdated purchases in stock history", async () => {
  const { signIn } = memberTestApp(client!);
  const member = await signIn({ name: "Reporter" });
  const productId = await beer();
  const past = new Date(Date.now() - 60_000).toISOString();
  // A member can only report a drink the fridge shows, which reads the stock ledger.
  expect((await request("/stock-purchases", "POST", {
    effectiveAt: new Date(Date.now() - 120_000).toISOString(), lines: [{ productId, quantity: 6, netAmountMinor: 600 }],
  })).status).toBe(201);
  expect((await request("/stock-counts", "POST", {
    countedAt: past, items: [{ productId, quantity: 6 }],
  })).status).toBe(201);
  expect((await member.request("/products/fridge/" + productId + "/empty-report", "POST")).status).toBe(201);
  const { path, editorId } = await startDraft();
  const { revision } = await (await request(path + "/items/" + productId, "POST", {
    action: "update", editorId, revision: null, quantity: 0,
  })).json();
  const saved = await request(path + "/finish", "POST", { editorId, revision, partial: true });
  expect(saved.status).toBe(201);
  const { id: countId } = await saved.json();
  const reports = async () => (await (await request("/reports")).json()).filter((report: { productId: string }) => report.productId === productId);
  expect(await reports()).toHaveLength(0);
  expect((await request("/stock-counts/" + countId + "/items/" + productId + "/corrections", "POST", {
    revision: 1, quantity: 1,
  })).status).toBe(409);
  const purchase = await request("/stock-purchases", "POST", {
    effectiveAt: past, lines: [{ productId, quantity: 2, netAmountMinor: 100 }],
  });
  expect(purchase.status, await purchase.clone().text()).toBe(201);
  expect((await request(path + "/undo", "POST")).status).toBe(200);
  expect(await reports()).toHaveLength(1);
  expect((await request("/stock-counts/" + countId)).status).toBe(404);
  const { id: purchaseId } = await purchase.json();
  expect((await request("/stock-purchases/" + purchaseId)).status).toBe(200);
});

integrationTest("undo ignores newer records for other drinks and is blocked by a later purchase of a counted drink", async () => {
  const [productId, otherId] = await Promise.all([beer(), beer()]);
  const { path, editorId } = await startDraft();
  const { revision } = await (await request(path + "/items/" + productId, "POST", {
    action: "update", editorId, revision: null, quantity: 3,
  })).json();
  expect((await request(path + "/finish", "POST", { editorId, revision, partial: true })).status).toBe(201);

  const soon = new Date(Date.now() + 60_000).toISOString();
  expect((await request("/stock-counts", "POST", { items: [{ productId: otherId, quantity: 1 }] })).status).toBe(201);
  expect((await request("/stock-purchases", "POST", {
    effectiveAt: soon, lines: [{ productId: otherId, quantity: 2, netAmountMinor: 100 }],
  })).status).toBe(201);
  expect(await (await request(draftPath)).json()).toMatchObject({ state: "finished", undoUntil: expect.any(String) });

  expect((await request("/stock-purchases", "POST", {
    effectiveAt: soon, lines: [{ productId, quantity: 2, netAmountMinor: 100 }],
  })).status).toBe(201);
  expect(await (await request(draftPath)).json()).toMatchObject({ state: "finished", undoUntil: null });
  const undo = await request(path + "/undo", "POST");
  expect(undo.status).toBe(409);
  expect(await undo.json()).toMatchObject({ code: "DRAFT_UNDO_UNAVAILABLE" });
});
