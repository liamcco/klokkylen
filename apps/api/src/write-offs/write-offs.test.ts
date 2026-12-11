import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";
import type { WriteOff, WriteOffSummary } from "@klokkylen/contracts/write-offs";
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

async function register(kind: "unit" | "liquor" = "unit") {
  const response = await request("/products", "POST", {
    name: "Write-off drink " + crypto.randomUUID(), kind, barcodes: [],
    ...(kind === "unit"
      ? { container: "can", shelf: "beer", initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" } }
      : { volumeMl: 700 }),
  });
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function purchase(productId: string, quantity: number, netAmountMinor: number, effectiveAt = minutesAgo(30)) {
  const response = await request("/stock-purchases", "POST", { effectiveAt, lines: [{ productId, quantity, netAmountMinor }] });
  expect(response.status).toBe(201);
  return await response.json() as StockPurchase;
}

async function balance(productId: string) {
  const [row] = await client!<{ quantity: number; average: number }[]>`
    select quantity, average_cost_minor::float as average from klokkylen.product_balances where product_id = ${productId}`;
  return row ?? { quantity: 0, average: 0 };
}

const save = (kind: "waste" | "representation", body: object, key?: string) => request("/" + kind, "POST", body, key);

integrationTest("Svinn lowers the balance and is valued at the average cost on hand", async () => {
  const beer = await register();
  await purchase(beer, 2, 2000, minutesAgo(30));
  await purchase(beer, 2, 6000, minutesAgo(20));
  expect(await balance(beer)).toEqual({ quantity: 4, average: 2000 });

  const response = await save("waste", {
    effectiveAt: minutesAgo(1), reason: "broken", lines: [{ productId: beer, quantity: 3, note: "Dropped crate" }], note: "Party",
  });
  expect(response.status).toBe(201);
  const saved = await response.json() as WriteOff;
  expect(saved).toMatchObject({
    kind: "waste", status: "saved", reason: "broken", note: "Party",
    lines: [{ productId: beer, quantity: 3, note: "Dropped crate" }],
    movements: [{ productId: beer, quantity: -3, unitCostMinor: 2000, balanceBefore: 4, balanceAfter: 1, averageCostAfterMinor: 2000 }],
  });
  expect(await balance(beer)).toEqual({ quantity: 1, average: 2000 });
  expect(await (await request(`/waste/${saved.id}`)).json()).toEqual(saved);
  const listed = await (await request("/waste")).json() as WriteOffSummary[];
  expect(listed.find(({ id }) => id === saved.id)).toMatchObject({ kind: "waste", reason: "broken" });
});

integrationTest("Representation posts the same way without a reason category, and the kinds stay apart", async () => {
  const beer = await register();
  await purchase(beer, 5, 5000);
  const response = await save("representation", { effectiveAt: minutesAgo(1), lines: [{ productId: beer, quantity: 2 }] });
  expect(response.status).toBe(201);
  const saved = await response.json() as WriteOff;
  expect(saved).toMatchObject({
    kind: "representation", reason: null, movements: [{ quantity: -2, unitCostMinor: 1000, balanceAfter: 3 }],
  });
  expect(await balance(beer)).toEqual({ quantity: 3, average: 1000 });

  expect((await request(`/waste/${saved.id}`)).status).toBe(404);
  expect((await request("/representation")).status).toBe(200);
  expect(((await (await request("/waste")).json()) as WriteOffSummary[]).some(({ id }) => id === saved.id)).toBe(false);
});

integrationTest("validates the reason category and the lines", async () => {
  const beer = await register();
  const gin = await register("liquor");
  await purchase(beer, 5, 5000);
  const line = { productId: beer, quantity: 1 };
  const effectiveAt = minutesAgo(1);
  const rejected = async (kind: "waste" | "representation", body: object, code = "INVALID_INPUT", status = 400) => {
    const response = await save(kind, { effectiveAt, ...body });
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
  };

  await rejected("waste", { lines: [line] });
  await rejected("waste", { lines: [line], reason: "stolen" });
  await rejected("representation", { lines: [line], reason: "broken" });
  await rejected("waste", { lines: [], reason: "broken" });
  await rejected("waste", { lines: [{ ...line, quantity: 0 }], reason: "broken" });
  await rejected("waste", { lines: [{ ...line, quantity: 1.5 }], reason: "broken" });
  await rejected("waste", { lines: [{ ...line, productId: gin }], reason: "broken" });
  await rejected("waste", { lines: [{ ...line, productId: crypto.randomUUID() }], reason: "broken" }, "INVALID_INPUT");
  await rejected("waste", { lines: [line], reason: "broken", effectiveAt: minutesAgo(-6) }, "FUTURE_EFFECTIVE_TIME");
  await rejected("waste", { lines: [line], reason: "broken", effectiveAt: minutesAgo(60 * 24 * 8) }, "REASON_REQUIRED");
  expect(await balance(beer)).toEqual({ quantity: 5, average: 1000 });

  const old = await save("waste", {
    lines: [line], reason: "expired", effectiveAt: minutesAgo(60 * 24 * 8), backdatingReason: "Found in old crate",
  });
  expect(old.status).toBe(201);
});

integrationTest("voiding restores the balance and the write-off can be entered again", async () => {
  const beer = await register();
  await purchase(beer, 4, 4000);
  const body = { effectiveAt: minutesAgo(5), reason: "spilt", lines: [{ productId: beer, quantity: 3 }] };
  const saved = await (await save("waste", body)).json() as WriteOff;
  expect(await balance(beer)).toEqual({ quantity: 1, average: 1000 });

  const voided = await request(`/records/${saved.id}/void`, "POST", { reason: "Wrong drink count" });
  expect(voided.status).toBe(200);
  expect(await balance(beer)).toEqual({ quantity: 4, average: 1000 });
  const detail = await (await request(`/waste/${saved.id}`)).json() as WriteOff;
  expect(detail).toMatchObject({ status: "void", voidReason: "Wrong drink count", lines: [{ quantity: 3 }], movements: [] });
  expect((await request(`/records/${saved.id}/void`, "POST", { reason: "Again" })).status).toBe(409);

  const again = await save("waste", { ...body, lines: [{ productId: beer, quantity: 2 }] });
  expect(again.status).toBe(201);
  expect(await balance(beer)).toEqual({ quantity: 2, average: 1000 });
});

integrationTest("an earlier change re-posts a later write-off at the new average cost", async () => {
  const beer = await register();
  await purchase(beer, 2, 2000, minutesAgo(30));
  const dear = await purchase(beer, 2, 6000, minutesAgo(20));
  const waste = await (await save("representation", { effectiveAt: minutesAgo(10), lines: [{ productId: beer, quantity: 2 }] })).json() as WriteOff;
  expect(waste.movements[0]).toMatchObject({ unitCostMinor: 2000, balanceAfter: 2 });

  expect((await request(`/records/${dear.id}/void`, "POST", { reason: "Wrong receipt" })).status).toBe(200);
  const after = await (await request(`/representation/${waste.id}`)).json() as WriteOff;
  expect(after.movements[0]).toMatchObject({ quantity: -2, unitCostMinor: 1000, balanceBefore: 2, balanceAfter: 0 });
  expect(await balance(beer)).toEqual({ quantity: 0, average: 1000 });

  // A backdated write-off before the remaining purchase leaves the balance negative and is flagged by the sign.
  const early = await (await save("waste", {
    effectiveAt: minutesAgo(40), reason: "broken", lines: [{ productId: beer, quantity: 1 }],
  })).json() as WriteOff;
  expect(early.movements[0]).toMatchObject({ balanceAfter: -1, unitCostMinor: 0 });
  expect(await balance(beer)).toEqual({ quantity: -1, average: 1000 });
});

integrationTest("replaying an Idempotency-Key returns the original write-off and posts nothing new", async () => {
  const beer = await register();
  await purchase(beer, 5, 5000);
  const body = { effectiveAt: minutesAgo(1), reason: "expired", lines: [{ productId: beer, quantity: 2 }] };
  const key = crypto.randomUUID();
  const retries = await Promise.all([save("waste", body, key), save("waste", body, key)]);
  expect(retries.map(({ status }) => status)).toEqual([201, 201]);
  const [original, replay] = await Promise.all(retries.map((response) => response.json() as Promise<WriteOff>));
  expect(replay).toEqual(original!);
  expect(await balance(beer)).toEqual({ quantity: 3, average: 1000 });

  const conflict = await save("waste", { ...body, reason: "broken" }, key);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ code: "OPERATION_KEY_CONFLICT" });
  // A key is bound to its kind: reusing it for Representation conflicts instead of posting.
  expect((await save("representation", { effectiveAt: body.effectiveAt, lines: body.lines }, key)).status).toBe(409);
  expect(await balance(beer)).toEqual({ quantity: 3, average: 1000 });
});

for (const kind of ["waste", "representation"] as const) {
  integrationTest(`${kind} records 20 cl from an individual bottle at its own cost and opens it`, async () => {
    const gin = await register("liquor");
    await purchase(gin, 1, 21000);
    const stock = async () => await (await request(`/liquor/${gin}`)).json() as LiquorProductDetail;
    const { bottles: [bottle] } = await stock();
    const bottleId = bottle!.id;
    const effectiveAt = minutesAgo(10);
    const body = { effectiveAt, lines: [{ productId: gin, bottleId, amountCl: 20 }], ...(kind === "waste" && { reason: "spilt" }) };
    const key = crypto.randomUUID();
    const response = await save(kind, body, key);
    expect(response.status).toBe(201);
    const saved = await response.json();
    expect(saved).toMatchObject({
      lines: [{ productId: gin, bottleId, quantity: 200 }],
      movements: [{ bottleId, quantity: -200, unitCostMinor: 30, balanceAfter: 500 }],
    });
    expect(await (await save(kind, body, key)).json()).toEqual(saved);
    expect(await stock()).toMatchObject({ bottles: [{ remainingMl: 500, status: "opened", openedAt: effectiveAt }] });

    expect((await request(`/records/${saved.id}/void`, "POST", { reason: "Wrong bottle" })).status).toBe(200);
    expect(await stock()).toMatchObject({ bottles: [{ remainingMl: 700, status: "unopened" }] });
  });
}

integrationTest("an outflow beyond the expected fill can be resolved by counting that bottle at zero", async () => {
  const gin = await register("liquor");
  await purchase(gin, 1, 7000, minutesAgo(40));
  await purchase(gin, 1, 70000, minutesAgo(35));
  const { bottles } = await (await request(`/liquor/${gin}`)).json() as LiquorProductDetail;
  const bottleId = bottles[1]!.id;
  const count = (remainingMl: number, effectiveAt: string) => request("/stock-counts", "POST", {
    partial: true, effectiveAt, items: [], bottles: [{ bottleId, remainingMl }],
  });
  expect((await count(70, minutesAgo(30))).status).toBe(201);
  const response = await save("representation", {
    effectiveAt: minutesAgo(25), lines: [{ productId: gin, bottleId, amountCl: 20 }],
  });
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ movements: [{ quantity: -200, balanceAfter: 570, averageCostAfterMinor: 10 }] });

  const at = minutesAgo(20);
  const expected = await request("/stock-counts/expected-bottles?" + new URLSearchParams({ at }));
  expect(await expected.json()).toContainEqual(expect.objectContaining({ bottleId, remainingMl: -130 }));
  const resolved = await count(0, at);
  expect(resolved.status).toBe(201);
  expect(await resolved.json()).toMatchObject({ bottles: [{ bottleId, differenceMl: 130, remainingMl: 0 }] });
});
