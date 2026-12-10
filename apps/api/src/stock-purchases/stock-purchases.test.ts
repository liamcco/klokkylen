import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import { recordedReceiptAmount, type StockPurchase } from "@klokkylen/contracts/stock-purchases";
import type { StockCount } from "@klokkylen/contracts/stock-counts";
import type { FridgeDrink, ProductList } from "@klokkylen/contracts/catalogue";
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

async function register(container: "can" | "bottle" = "can") {
  const name = "Stock purchase beer " + crypto.randomUUID();
  const response = await request("/products", "POST", {
    name, kind: "unit", container, shelf: "beer", barcodes: [],
    initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
  });
  expect(response.status).toBe(201);
  const { id } = await response.json() as { id: string };
  return { id, name };
}

async function count(productId: string, quantity: number, countedAt: string) {
  const response = await request("/stock-counts", "POST", { items: [{ productId, quantity }], countedAt });
  expect(response.status).toBe(201);
  const { id } = await response.json() as { id: string };
  return id;
}

async function details(id: string) {
  const response = await request(`/stock-purchases/${id}`);
  expect(response.status).toBe(200);
  return response.json() as Promise<StockPurchase>;
}

integrationTest("backdated packs recalculate reconciliation and values, and a correction keeps prior results", async () => {
  const beer = await register();
  const now = Date.now();
  const openedAt = new Date(now - 4 * 86_400_000).toISOString();
  const arrivedAt = new Date(now - 3 * 86_400_000).toISOString();
  const countedAt = new Date(now - 2 * 86_400_000).toISOString();
  await count(beer.id, 3, openedAt);
  const closing = await count(beer.id, 1, countedAt);
  const closingItem = async () => (await (await request("/stock-counts/" + closing)).json() as StockCount).items[0];

  expect(await closingItem()).toMatchObject({ quantity: 1, expectedQuantity: 3, inferredSales: 2 });

  const line = { productId: beer.id, quantity: 2, unitsPerPack: 6, netAmountMinor: 12000, note: "Discount applied" };
  const receipt = {
    arrivedAt, lines: [line, { ...line, quantity: 3, unitsPerPack: null, netAmountMinor: 6000, pantPerCanMinor: 100 }],
    receiptTotalMinor: 21400, receiptNote: "Includes snacks",
  };
  const response = await request("/stock-purchases", "POST", receipt);
  expect(response.status).toBe(201);
  const { id } = await response.json() as { id: string };
  const saved = await details(id);
  const savedReceipt = {
    ...receipt, lines: [{ ...line, pantMinor: 2400 }, { ...line, quantity: 3, unitsPerPack: null, netAmountMinor: 6000, pantMinor: 300 }],
  };
  expect(saved).toMatchObject(savedReceipt);
  expect((saved.receiptTotalMinor ?? 0) - recordedReceiptAmount(saved)).toBe(700);
  // 18 units on hand at the weighted net cost of 1200 öre per unit.
  expect(saved.inventoryAtArrival).toMatchObject([{ quantity: 18, purchaseValueMinor: 21600, sellingValueMinor: 45000 }]);
  expect(saved.audit[0]?.previousInventory.counts).toMatchObject([{ countId: closing, expectedQuantity: 3, inferredSales: 2 }]);
  expect(await closingItem()).toMatchObject({ quantity: 1, expectedQuantity: 18, inferredSales: 17 });

  const correction = {
    ...receipt, arrivedAt: new Date(now - 86_400_000).toISOString(), lines: [{ ...line, quantity: 1, netAmountMinor: 9000, pantPerCanMinor: 0 }],
    reason: "Delivery came on Thursday", revision: 1,
  };
  const writes = await Promise.all([
    request(`/stock-purchases/${id}/corrections`, "POST", correction),
    request(`/stock-purchases/${id}/corrections`, "POST", correction),
  ]);
  expect(writes.map(({ status }) => status).sort()).toEqual([201, 409]);
  const revised = await details(id);
  expect(revised).toMatchObject({ revision: 2, lines: [{ pantMinor: 0 }], arrivedAt: correction.arrivedAt });
  expect(revised.inventoryAtArrival).toMatchObject([{ quantity: 7, purchaseValueMinor: 10500, sellingValueMinor: 17500 }]);
  expect(revised.audit[0]).toMatchObject({
    reason: correction.reason,
    previousReceipt: savedReceipt,
    previousInventory: {
      counts: [{ countId: closing, expectedQuantity: 18, inferredSales: 17 }],
      values: expect.arrayContaining([
        expect.objectContaining({ quantity: 1, purchaseValueMinor: 1200, sellingValueMinor: 2500 }),
      ]),
    },
  });
  expect(await closingItem()).toMatchObject({ quantity: 1, expectedQuantity: 3, inferredSales: 2 });

  const list = await request("/products?q=" + encodeURIComponent(beer.name));
  expect(await list.json() as ProductList).toMatchObject({ products: [{ expectedStock: 7 }] });
});

integrationTest("uses the same reconciliation in count detail and purchase audit at equal effective times", async () => {
  const { id: productId } = await register();
  const countedAt = new Date(Date.now() - 86_400_000).toISOString();
  const lines = [{ productId, quantity: 10, netAmountMinor: 1000 }];
  const arrival = await request("/stock-purchases", "POST", { arrivedAt: countedAt, lines });
  expect(arrival.status).toBe(201);
  const { id } = await arrival.json() as { id: string };

  const first = await count(productId, 7, countedAt);
  const second = await count(productId, 2, countedAt);
  const correction = await request(`/stock-purchases/${id}/corrections`, "POST", {
    arrivedAt: countedAt,
    lines: [{ ...lines[0], quantity: 12 }],
    revision: 1,
    reason: "Correct the quantity on the receipt",
  });
  expect(correction.status).toBe(201);

  const firstResult = { expectedQuantity: 10, inferredSales: 3, stockAdjustment: 0 };
  const secondResult = { expectedQuantity: 7, inferredSales: 5, stockAdjustment: 0 };
  expect((await details(id)).audit[0]?.previousInventory.counts).toMatchObject(expect.arrayContaining([
    expect.objectContaining({ countId: first, ...firstResult }),
    expect.objectContaining({ countId: second, ...secondResult }),
  ]));
  const check = async (countId: string) => (await (await request(`/stock-counts/${countId}`)).json() as StockCount).items;
  expect(await check(first)).toMatchObject([{ ...firstResult, expectedQuantity: 12, inferredSales: 5 }]);
  expect(await check(second)).toMatchObject([secondResult]);
});

integrationTest("locks old stock purchases and rejects corrections that move a recent arrival beyond the window", async () => {
  const { id: productId } = await register();
  const old = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const recent = new Date(Date.now() - 29 * 86_400_000).toISOString();
  const lines = [{ productId, quantity: 1, netAmountMinor: 100 }];
  for (const arrivedAt of [old, recent]) {
    const saved = await request("/stock-purchases", "POST", { arrivedAt, lines });
    expect(saved.status).toBe(201);
    const { id } = await saved.json();
    const response = await request(`/stock-purchases/${id}/corrections`, "POST", {
      arrivedAt: arrivedAt === old ? recent : old, lines, revision: 1, reason: "Move arrival",
    });
    expect(response.status).toBe(409);
    expect(await details(id)).toMatchObject({ arrivedAt, revision: 1 });
  }
});

integrationTest("a delivery establishes expected stock and is attributed to just one count at its arrival time", async () => {
  const beer = await register();
  await request(`/products/${beer.id}/status`, "PATCH", { active: false });
  const arrivedAt = "2026-01-02T12:00:00.000Z";
  const line = { productId: beer.id, quantity: 2, netAmountMinor: 0 };
  const receipt = { arrivedAt, lines: [line] };
  expect((await request("/stock-purchases", "POST", receipt)).status).toBe(201);
  const fridge = await request("/products/fridge");
  expect(await fridge.json()).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: beer.id, availability: "Low stock" }),
  ]));
  const first = await count(beer.id, 1, arrivedAt);
  const second = await count(beer.id, 1, arrivedAt);
  const readCount = async (id: string) => (await (await request("/stock-counts/" + id)).json() as StockCount).items;
  expect(await readCount(first)).toMatchObject([{ quantity: 1, expectedQuantity: 2, inferredSales: 1 }]);
  expect(await readCount(second)).toMatchObject([{ quantity: 1, expectedQuantity: 1, inferredSales: 0 }]);

  for (const invalid of [
    { ...receipt, arrivedAt: "2026-02-31T12:00:00Z" },
    { ...receipt, lines: [{ ...line, unitsPerPack: 2147483647 }] },
    { ...receipt, lines: [{ ...line, pantPerCanMinor: -100 }] },
    { ...receipt, lines: [line, { ...line, productId: crypto.randomUUID() }] },
  ]) {
    expect((await request("/stock-purchases", "POST", invalid)).status).toBe(400);
  }
});

integrationTest("stock purchases add cans, glass bottles and liquor to their respective inventories", async () => {
  const product = await request("/products", "POST", {
    name: "Stock purchase gin " + crypto.randomUUID(), kind: "liquor", barcodes: [],
  });
  expect(product.status).toBe(201);
  const { id: productId } = await product.json() as { id: string };
  const arrivedAt = "2026-01-02T12:00:00.000Z";
  const line = { productId, quantity: 1, unitsPerPack: 2, netAmountMinor: 801, note: null };
  expect((await request("/stock-purchases", "POST", { arrivedAt, lines: [{ ...line, pantPerCanMinor: 100 }] })).status).toBe(400);
  const { id: bottleId } = await register("bottle");
  const bottleLine = { ...line, productId: bottleId, quantity: 2 };
  expect((await request("/stock-purchases", "POST", { arrivedAt, lines: [{ ...bottleLine, pantPerCanMinor: 100 }] })).status).toBe(400);
  const { id: canId } = await register("can");
  const response = await request("/stock-purchases", "POST", {
    arrivedAt, lines: [line, { ...line, productId: canId, pantPerCanMinor: 100 }, bottleLine],
  });
  expect(response.status).toBe(201);
  const { id } = await response.json() as { id: string };
  const saved = await details(id);
  expect(saved.lines).toMatchObject([
    { id: expect.any(String), pantMinor: null },
    { pantMinor: 200 },
    { productId: bottleId, quantity: 2, unitsPerPack: 2, netAmountMinor: 801, pantMinor: null },
  ]);
  const member = await memberTestApp(client!).signIn();
  const fridge = await member.request("/products/fridge");
  expect(fridge.status).toBe(200);
  const drinks: FridgeDrink[] = await fridge.json();
  expect(drinks.find(({ id }) => id === bottleId)).toMatchObject({ container: "bottle", availability: "In stock" });
  expect(drinks.find(({ id }) => id === productId)).toBeUndefined();

  const countId = await count(bottleId, 2, new Date(Date.now() - 1000).toISOString());
  const observation: StockCount = await (await request(`/stock-counts/${countId}`)).json();
  expect(observation.items).toMatchObject([{ productId: bottleId, expectedQuantity: 4, inferredSales: 2 }]);
  const inventory = await request(`/liquor/${productId}`);
  expect(inventory.status).toBe(200);
  expect(await inventory.json()).toMatchObject({ bottles: [
    { stockPurchaseId: id, stockPurchaseLineId: saved.lines[0]?.id, arrivedAt, costMinor: 400.5, openedAt: null, emptiedAt: null },
    { stockPurchaseId: id, stockPurchaseLineId: saved.lines[0]?.id, arrivedAt, costMinor: 400.5, openedAt: null, emptiedAt: null },
  ] });
});

integrationTest("saves the entered unit purchase price and leaves it alone on receipt-only corrections", async () => {
  const { id: productId, name } = await register();
  const path = "/products?q=" + encodeURIComponent(name);
  const price = async () => (await (await request(path)).json() as ProductList).products[0]?.purchasePriceMinor;
  expect(await price()).toBeNull();

  const arrivedAt = new Date(Date.now() - 1000).toISOString();
  const line = { productId, quantity: 3, netAmountMinor: 3750, purchasePriceMinor: 1250 };
  const rejected = await request("/stock-purchases", "POST", { arrivedAt, lines: [{ ...line, netAmountMinor: 3700 }] });
  expect(rejected.status).toBe(400);
  expect(await price()).toBeNull();

  const created = await request("/stock-purchases", "POST", { arrivedAt, lines: [line] });
  expect(created.status).toBe(201);
  const { id } = await created.json() as { id: string };
  const stockPurchase = await details(id);
  expect(recordedReceiptAmount(stockPurchase)).toBe(4350);
  expect(await price()).toBe(1250);

  const correction = await request(`/stock-purchases/${id}/corrections`, "POST", {
    arrivedAt, revision: 1, reason: "Corrected price",
    lines: [{ ...line, id: stockPurchase.lines[0]!.id, netAmountMinor: 3300, purchasePriceMinor: 1100 }],
  });
  expect(correction.status).toBe(201);
  expect(await price()).toBe(1100);

  const product = { name, kind: "unit", container: "can", shelf: "beer", barcodes: [] };
  expect((await request(`/products/${productId}`, "PUT", { ...product, purchasePriceMinor: 1400 })).status).toBe(200);
  expect((await request(`/products/${productId}`, "PUT", product)).status).toBe(200);
  expect(await price()).toBe(1400);

  const receiptOnly = await request(`/stock-purchases/${id}/corrections`, "POST", {
    arrivedAt, revision: 2, reason: "Added receipt note", receiptNote: "Found the receipt",
    lines: [{ productId, id: stockPurchase.lines[0]!.id, quantity: 3, netAmountMinor: 3300 }],
  });
  expect(receiptOnly.status).toBe(201);
  expect(await price()).toBe(1400);
});

integrationTest("records free cans without overwriting their default purchase price", async () => {
  const { id: productId, name } = await register();
  const arrivedAt = new Date(Date.now() - 1000).toISOString();
  const paid = await request("/stock-purchases", "POST", {
    arrivedAt,
    lines: [{ productId, quantity: 3, netAmountMinor: 3000, purchasePriceMinor: 1000 }],
  });
  expect(paid.status).toBe(201);

  const free = await request("/stock-purchases", "POST", {
    arrivedAt,
    lines: [{ productId, quantity: 2, netAmountMinor: 0, purchasePriceMinor: 0, pantPerCanMinor: 0 }],
  });
  expect(free.status).toBe(201);
  const { id } = await free.json() as { id: string };
  const stockPurchase = await details(id);
  expect(stockPurchase.lines).toMatchObject([{ productId, quantity: 2, netAmountMinor: 0, pantMinor: 0 }]);
  expect(recordedReceiptAmount(stockPurchase)).toBe(0);

  const listed = await request("/products?q=" + encodeURIComponent(name));
  expect(await listed.json() as ProductList).toMatchObject({
    products: [{ id: productId, expectedStock: 5, purchasePriceMinor: 1000 }],
  });
});

integrationTest("reads restored receipt revisions and round-trips a legacy pack's exact net and pant", async () => {
  const can = await register();
  const arrivedAt = new Date(Date.now() - 3_600_000).toISOString();
  const line = { productId: can.id, quantity: 1, unitsPerPack: 3, netAmountMinor: 1000, note: "Pack discount" };
  const response = await request("/stock-purchases", "POST", { arrivedAt, lines: [line], receiptTotalMinor: 1101 });
  expect(response.status).toBe(201);
  const { id } = await response.json() as { id: string };

  // Older backup data includes receipt revisions without line IDs and pant stored as a line total.
  const previousReceipt = { arrivedAt, receiptTotalMinor: 1101, receiptNote: null, lines: [{ ...line, pantMinor: 101 }] };
  const previousInventory = {
    values: [{ productId: can.id, at: arrivedAt.replace("Z", "+00:00"), quantity: 3, purchaseValueMinor: 1000, sellingValueMinor: null }],
    counts: [],
  };
  await client!`update klokkylen.stock_purchase_lines set pant_minor = 101 where stock_purchase_id = ${id}`;
  await client!`update klokkylen.stock_purchases set pant_minor = 101, returned_pant_minor = 50 where id = ${id}`;
  await client!`update klokkylen.stock_purchase_audit
    set previous_receipt = ${client!.json(previousReceipt)}, previous_inventory = ${client!.json(previousInventory)},
      recorded_by = 'Restored admin'
    where stock_purchase_id = ${id}`;

  const restored = await details(id);
  expect(restored.audit[0]).toMatchObject({ previousReceipt, previousInventory, recordedBy: "Restored admin" });
  expect(restored.audit[0]?.previousReceipt?.lines[0]).not.toHaveProperty("id");
  expect(restored).toMatchObject({ legacyPantMinor: 101, legacyReturnedPantMinor: 50 });
  expect(recordedReceiptAmount(restored)).toBe(1101);
  const lineId = restored.lines[0]!.id;
  const keepPant = { ...line, id: lineId, keepRecordedPant: true };
  const correction = { arrivedAt, revision: 1, reason: "Receipt note", receiptNote: "Restored", receiptTotalMinor: 1101 };
  expect((await request(`/stock-purchases/${id}/corrections`, "POST", { ...correction, lines: [{ ...keepPant, quantity: 2 }] })).status).toBe(400);
  expect((await request(`/stock-purchases/${id}/corrections`, "POST", { ...correction, lines: [keepPant] })).status).toBe(201);
  expect((await request(`/stock-purchases/${id}/corrections`, "POST", { ...correction, lines: [keepPant] })).status).toBe(409);

  const revised = await details(id);
  expect(revised.lines).toEqual([{ ...line, id: lineId, pantMinor: 101 }]);
  expect(recordedReceiptAmount(revised)).toBe(1101);
  expect(revised.audit).toMatchObject([
    { revision: 2, previousReceipt: {
      ...previousReceipt, legacyPantMinor: 101, legacyReturnedPantMinor: 50,
      lines: [{ ...line, id: lineId, pantMinor: 101 }],
    } },
    { revision: 1, previousReceipt, previousInventory },
  ]);
});

integrationTest("concurrent stock purchase retries return one record and conflicting key reuse is rejected", async () => {
  const drink = await register();
  const arrivedAt = new Date(Date.now() - 3_600_000).toISOString();
  const receipt = { arrivedAt, lines: [{ productId: drink.id, quantity: 4, netAmountMinor: 1000 }] };
  const key = crypto.randomUUID();
  const retries = await Promise.all([
    request("/stock-purchases", "POST", receipt, key), request("/stock-purchases", "POST", receipt, key),
  ]);
  expect(retries.map(({ status }) => status)).toEqual([201, 201]);
  expect(await retries[0]!.json()).toEqual(await retries[1]!.json());
  const conflict = await request("/stock-purchases", "POST", { ...receipt, receiptNote: "Different receipt" }, key);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ code: "OPERATION_KEY_CONFLICT" });
  const products = await request("/products?q=" + encodeURIComponent(drink.name));
  expect(await products.json()).toMatchObject({ products: [{ id: drink.id, expectedStock: 4 }] });
});
