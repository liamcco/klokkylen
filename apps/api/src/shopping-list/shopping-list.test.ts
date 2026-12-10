import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { Product } from "@klokkylen/contracts/catalogue";
import type { ShoppingList } from "@klokkylen/contracts/shopping-list";
import { memberTestApp } from "../auth/member-test-app";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const integrationTest = test.skipIf(!client);
afterAll(async () => client?.end());

type Levels = { minLevel?: number | null; parLevel?: number | null };

async function setup() {
  const { signIn } = memberTestApp(client!);
  const admin = await signIn({ admin: true });

  async function register(levels: Levels = {}, extra: Record<string, unknown> = {}) {
    const name = "Att köpa beer " + crypto.randomUUID();
    const response = await admin.request("/products", "POST", {
      name, kind: "unit", container: "can", shelf: "beer", barcodes: [],
      initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" }, ...levels, ...extra,
    });
    expect(response.status).toBe(201);
    const { id } = await response.json() as { id: string };
    return { id, name };
  }

  async function buy(productId: string, quantity: number) {
    const response = await admin.request("/stock-purchases", "POST", {
      effectiveAt: new Date(Date.now() - 60_000).toISOString(),
      lines: [{ productId, quantity, netAmountMinor: quantity * 1000 }],
    });
    expect(response.status).toBe(201);
  }

  async function list() {
    const response = await admin.request("/shopping-list");
    expect(response.status).toBe(200);
    return await response.json() as ShoppingList;
  }

  return { admin, signIn, register, buy, list };
}

integrationTest("a drink at or below its minimum is listed with par minus balance, and one above it is not", async () => {
  const { register, buy, list } = await setup();
  const below = await register({ minLevel: 3, parLevel: 12 });
  const at = await register({ minLevel: 3, parLevel: 10 });
  const above = await register({ minLevel: 3, parLevel: 10 });
  const unwatched = await register();
  await buy(below.id, 1);
  await buy(at.id, 3);
  await buy(above.id, 4);
  await buy(unwatched.id, 0 + 1);

  const { belowMinimum } = await list();
  const find = (id: string) => belowMinimum.find(({ productId }) => productId === id);
  expect(find(below.id)).toMatchObject({ name: below.name, balance: 1, minLevel: 3, parLevel: 12, suggestedQuantity: 11 });
  expect(find(at.id)).toMatchObject({ balance: 3, suggestedQuantity: 7 });
  expect(find(above.id)).toBeUndefined();
  expect(find(unwatched.id)).toBeUndefined();
});

integrationTest("a drink without a par level has no suggested quantity, and an empty drink with a minimum is listed", async () => {
  const { register, list } = await setup();
  const noPar = await register({ minLevel: 0 });
  const entry = (await list()).belowMinimum.find(({ productId }) => productId === noPar.id);
  expect(entry).toMatchObject({ balance: 0, minLevel: 0, parLevel: null, suggestedQuantity: null });
});

integrationTest("inactive drinks never appear", async () => {
  const { admin, register, list } = await setup();
  const drink = await register({ minLevel: 5 });
  expect((await list()).belowMinimum.some(({ productId }) => productId === drink.id)).toBe(true);
  expect((await admin.request(`/products/${drink.id}/status`, "PATCH", { active: false })).status).toBe(200);
  expect((await list()).belowMinimum.some(({ productId }) => productId === drink.id)).toBe(false);
});

integrationTest("min and par levels are saved with the product and validated", async () => {
  const { admin, register } = await setup();
  const drink = await register({ minLevel: 2, parLevel: 8 });
  const read = async () => {
    const { products } = await (await admin.request("/products")).json() as { products: Product[] };
    return products.find(({ id }) => id === drink.id);
  };
  expect(await read()).toMatchObject({ minLevel: 2, parLevel: 8 });

  const edit = (levels: Levels) => admin.request(`/products/${drink.id}`, "PUT", {
    name: drink.name, kind: "unit", container: "can", shelf: "beer", barcodes: [], ...levels,
  });
  expect((await edit({ minLevel: 2, parLevel: 2 })).status).toBe(200);
  expect(await read()).toMatchObject({ minLevel: 2, parLevel: 2 });
  expect((await edit({ minLevel: 2, parLevel: -1 })).status).toBe(400);
  expect((await edit({ minLevel: -1 })).status).toBe(400);
  expect((await edit({ minLevel: 1.5 })).status).toBe(400);
  expect((await edit({ minLevel: 4, parLevel: 6 })).status).toBe(200);
  expect(await read()).toMatchObject({ minLevel: 4, parLevel: 6 });
  expect((await edit({})).status).toBe(200);
  expect(await read()).toMatchObject({ minLevel: null, parLevel: null });


});

integrationTest("liquor restock levels use ml and the suggestion is par minus balance", async () => {
  const { register, buy, list } = await setup();
  const liquor = await register({ minLevel: 700, parLevel: 500 }, {
    kind: "liquor", volumeMl: 700, container: null, shelf: null,
  });
  await buy(liquor.id, 1);
  const entry = (await list()).belowMinimum.find(({ productId }) => productId === liquor.id);
  expect(entry).toMatchObject({ kind: "liquor", balance: 700, minLevel: 700, parLevel: 500, suggestedQuantity: -200 });
});

integrationTest("wishes are grouped by product with distinct member counts and leave the list once archived", async () => {
  const { admin, signIn, list } = await setup();
  const first = await signIn();
  const second = await signIn();
  const productNumber = String(Date.now());
  const link = `https://www.systembolaget.se/produkt/ol/att-kopa-ipa-${productNumber}/`;
  for (const member of [first, first, second]) {
    expect((await member.request("/wishes/submit", "POST", { productUrl: link })).status).toBe(201);
  }
  const group = (await list()).wishes.find((wish) => wish.productNumber === productNumber);
  expect(group).toMatchObject({ productUrl: link, memberCount: 2 });

  expect((await admin.request(`/wishes/${group!.id}/archive`, "POST")).status).toBe(200);
  expect((await list()).wishes.some((wish) => wish.productNumber === productNumber)).toBe(false);
  expect((await first.request("/shopping-list")).status).toBe(403);
});
