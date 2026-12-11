import { afterAll, expect, setSystemTime, test } from "bun:test";
import postgres from "postgres";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";

const databaseUrl = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl) : undefined;
const app = createApp(client, signedInAsAdmin);
const integrationTest = test.skipIf(!client);

afterAll(async () => client?.end());

function request(path = "", method = "GET", body?: unknown, key?: string) {
  return app.request("/api/products" + path, {
    method,
    headers: { "Content-Type": "application/json", ...(key && { "Idempotency-Key": key }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const sample = {
  kind: "unit",
  shelf: "cider-seltzer",
  container: "can",
  initialPrice: { amountMinor: 4500, effectiveDate: "2026-01-01" },
};

integrationTest("shares tags across products and preserves them when assignments change", async () => {
  const suffix = crypto.randomUUID();
  const tag = "IPA " + suffix;
  const first = { ...sample, name: "First tagged drink " + suffix, barcodes: [] };
  const second = { ...first, name: "Second tagged drink " + suffix };
  const responses = await Promise.all([
    request("", "POST", { ...first, tags: [` ${tag} `, tag.toLowerCase()] }),
    request("", "POST", { ...second, tags: [tag.toLowerCase()] }),
  ]);
  expect(responses.map(({ status }) => status)).toEqual([201, 201]);
  const [{ id: firstId }, { id: secondId }] = await Promise.all(responses.map((response) => response.json()));

  const catalogueTags: string[] = await (await request("/tags")).json();
  const matches = catalogueTags.filter((name) => name.toLowerCase() === tag.toLowerCase());
  expect(matches).toHaveLength(1);
  const lookup = async () => (await request("?q=" + suffix)).json();
  expect(await lookup()).toMatchObject({ products: [
    { id: firstId, tags: matches }, { id: secondId, tags: matches },
  ] });

  expect((await request("/" + firstId, "PUT", first)).status).toBe(200);
  expect((await lookup()).products[0].tags).toEqual(matches);
  expect((await request("/" + firstId, "PUT", { ...first, tags: [123] })).status).toBe(400);
  expect((await request("/" + firstId, "PUT", { ...first, tags: [] })).status).toBe(200);
  expect((await request("/" + secondId, "PUT", { ...second, tags: [] })).status).toBe(200);
  expect((await lookup()).products.map((product: { tags: string[] }) => product.tags)).toEqual([[], []]);
  expect(await (await request("/tags")).json()).toContain(matches[0]);
});

integrationTest("keeps a product searchable by name and exact barcode when inactive", async () => {
  const suffix = crypto.randomUUID();
  const name = "Test Cider " + suffix;
  const barcode = "000" + suffix;
  const response = await request("", "POST", { ...sample, name, barcodes: [barcode] });
  expect(response.status).toBe(201);
  const { id } = await response.json();

  const lookup = await request("?q=" + barcode);
  expect(await lookup.json()).toMatchObject({
    products: [{ name, active: true, barcodes: [barcode], currentPriceMinor: 4500 }],
  });
  expect(await (await request("?q=" + barcode.slice(1))).json()).toMatchObject({ products: [] });

  expect((await request("/" + id + "/status", "PATCH", { active: false })).status).toBe(200);
  const inactive = await request("?q=" + encodeURIComponent(name.toUpperCase()));
  expect(await inactive.json()).toMatchObject({ products: [{ id, active: false }] });

  expect((await request("/" + id + "/status", "PATCH", { active: true })).status).toBe(200);
  expect(await (await request("?q=" + barcode)).json()).toMatchObject({ products: [{ id, active: true }] });
});

integrationTest("rolls back registration and updates when a barcode belongs to another product", async () => {
  const suffix = crypto.randomUUID();
  const barcode = "000" + suffix;
  const owner = await request("", "POST", { ...sample, name: "Owner " + suffix, barcodes: [barcode] });
  expect(owner.status).toBe(201);
  const name = "Second product " + suffix;
  expect((await request("", "POST", { ...sample, name, barcodes: [barcode] })).status).toBe(409);
  expect(await (await request("?q=" + encodeURIComponent(name))).json()).toMatchObject({ products: [] });

  const otherBarcode = "001" + suffix;
  const other = await request("", "POST", { ...sample, name, barcodes: [otherBarcode] });
  const { id } = await other.json();
  expect((await request("/" + id, "PUT", { ...sample, name: "Renamed", barcodes: [barcode] })).status).toBe(409);
  expect(await (await request("?q=" + otherBarcode)).json()).toMatchObject({ products: [{ id, name }] });
});

integrationTest("finds visible fridge drinks by exact barcode without exposing catalogue data", async () => {
  const barcode = "000" + crypto.randomUUID();
  const created = await request("", "POST", { ...sample, name: "Test scanner " + barcode, barcodes: [barcode] });
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const path = "/fridge?barcode=";

  const response = await request(path + barcode);
  expect(response.status).toBe(200);
  const matches = await response.json();
  expect(matches).toMatchObject([{ id, availability: "Sold out" }]);
  expect(matches[0]).not.toHaveProperty("barcodes");
  expect(await (await request(path + barcode.slice(1))).json()).toEqual([]);
  expect((await request(path)).status).toBe(400);

  expect((await request("/" + id + "/status", "PATCH", { active: false })).status).toBe(200);
  expect(await (await request(path + barcode)).json()).toEqual([]);
});

integrationTest("validates product kind, shelf and barcode type", async () => {
  const name = "Test liquor " + crypto.randomUUID();
  const liquor = { ...sample, name, kind: "liquor", container: null, volumeMl: 700, alcoholByVolume: 40, barcodes: [] };
  expect((await request("", "POST", liquor)).status).toBe(400);
  expect((await request("", "POST", { ...liquor, shelf: null, barcodes: [123] })).status).toBe(400);
  expect((await request("", "POST", { ...liquor, shelf: null, barcodes: ["0001\n0002"] })).status).toBe(400);
  const registered = await request("", "POST", { ...liquor, shelf: null, initialPrice: undefined });
  expect(registered.status).toBe(201);
  const { id } = await registered.json();
  expect(await (await request(`/${id}/prices`)).json()).toEqual([]);
  expect(await (await request("?q=" + encodeURIComponent(name))).json()).toMatchObject({
    products: [{ name, kind: "liquor", shelf: null, container: null, volumeMl: 700, alcoholByVolume: 40, currentPriceMinor: 2000 }],
  });
  const search = "?q=" + encodeURIComponent(name);
  expect((await request(`/${id}/prices`, "POST", { effectiveDate: "2099-01-01", amountMinor: 3000 })).status).toBe(201);
  expect(await (await request(search)).json()).toMatchObject({
    products: [{ currentPriceMinor: 2000 }],
  });
  expect((await request(`/${id}/prices`, "POST", { effectiveDate: "2025-01-01", amountMinor: 0 })).status).toBe(201);
  expect(await (await request(search)).json()).toMatchObject({
    products: [{ currentPriceMinor: 0 }],
  });
  expect((await request("/invalid/prices")).status).toBe(404);
});

integrationTest("protects the Alcohol-free shelf and updates drink measurements", async () => {
  await expect(client!`insert into klokkylen.products (name, kind, shelf, container)
    values ('Legacy unknown ABV', 'unit', 'alcohol-free', 'can')`)
    .rejects.toMatchObject({ constraint_name: "products_alcohol_free_explicit_zero_abv" });
  const name = "Sparkling water " + crypto.randomUUID();
  const product = { ...sample, name, shelf: "alcohol-free", volumeMl: 330, barcodes: [] };
  expect((await request("", "POST", { ...product, alcoholByVolume: 4.5 })).status).toBe(400);
  expect((await request("", "POST", product)).status).toBe(400);
  expect((await request("", "POST", { ...product, alcoholByVolume: 0, volumeMl: -1 })).status).toBe(400);
  const created = await request("", "POST", { ...product, alcoholByVolume: 0 });
  expect(created.status).toBe(201);
  const { id } = await created.json();
  expect((await request("/" + id, "PUT", { ...product, alcoholByVolume: 0.5 })).status).toBe(400);
  expect((await request("/" + id, "PUT", {
    ...product, shelf: "other", alcoholByVolume: 1.25, volumeMl: 335,
  })).status).toBe(200);
  expect(await (await request("?q=" + encodeURIComponent(name))).json()).toMatchObject({
    products: [{ id, shelf: "other", volumeMl: 335, alcoholByVolume: 1.25 }],
  });
});

integrationTest("projects active shelf drinks and current prices for the fridge", async () => {
  const suffix = crypto.randomUUID();
  const name = "Fridge cider " + suffix;
  const cider = await request("", "POST", { ...sample, name, volumeMl: 330, barcodes: [suffix], tags: ["Torr"] });
  expect(cider.status).toBe(201);
  const { id } = await cider.json();
  const liquor = await request("", "POST", {
    ...sample, name: "Liquor " + suffix, kind: "liquor", shelf: null, barcodes: [], tags: ["Ekfat"],
  });
  expect(liquor.status).toBe(201);
  const liquorId = (await liquor.json()).id;

  const fridgeResponse = await request("/fridge");
  expect(fridgeResponse.headers.get("Cache-Control")).toBe("no-store");
  const fridge = await fridgeResponse.json();
  expect(fridge.find((drink: { id: string }) => drink.id === id)).toEqual({
    id, name, shelf: "cider-seltzer", container: "can", volumeMl: 330, alcoholByVolume: null, imageUrl: null,
    currentPriceMinor: 4500, availability: "Sold out", tags: ["Torr"], description: null, productUrl: null,
    heartCount: 0, hearted: false, reportedEmpty: false,
  });
  expect(fridge.some((drink: { id: string }) => drink.id === liquorId)).toBe(false);
  const liquorProducts = await (await app.request("/api/liquor")).json();
  expect(liquorProducts.find((product: { id: string }) => product.id === liquorId)).toMatchObject({ tags: ["Ekfat"] });
  expect((await request("/" + id + "/status", "PATCH", { active: false })).status).toBe(200);
  const updated = await (await request("/fridge")).json();
  expect(updated.some((drink: { id: string }) => drink.id === id)).toBe(false);
});

integrationTest("sets, replaces and clears the image URL shown in the catalogue and fridge", async () => {
  const name = "Linked image " + crypto.randomUUID();
  const product = { ...sample, name, barcodes: [] };
  const imageUrl = "https://assets.icanet.se/images/cs_srgb,c_lpad,q_auto,f_auto,w_350,h_350,dpr_2/v1792663848/havb2fvvob0pgcyogipm/lask-cola-zero-cherry-33cl-coca-cola-2975822";
  const cdnImage = "https://product-cdn.systembolaget.se/productimages/65773391/65773391_400.webp";
  const replacement = `https://www.systembolaget.se/_next/image/?url=${encodeURIComponent(cdnImage)}&w=768&q=75`;
  const created = await request("", "POST", { ...product, imageUrl });
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const path = "/" + id;

  async function expectImage(expected: string | null) {
    const catalogue = await request("?q=" + encodeURIComponent(name));
    expect(await catalogue.json()).toMatchObject({ products: [{ id, imageUrl: expected }] });
    const fridge = await (await request("/fridge")).json();
    expect(fridge.find((drink: { id: string }) => drink.id === id)).toMatchObject({ imageUrl: expected });
  }

  await expectImage(imageUrl);
  expect((await request(path, "PUT", { ...product, imageUrl: "data:image/webp;base64,AAAA" })).status).toBe(400);
  expect((await request(path, "PUT", product)).status).toBe(200);
  await expectImage(imageUrl);
  expect((await request(path, "PUT", { ...product, imageUrl: replacement })).status).toBe(400);
  expect((await request(path, "PUT", { ...product, alcoholByVolume: 5 })).status).toBe(400);
  expect((await request(path, "PUT", { ...product, alcoholByVolume: 5, imageUrl: replacement })).status).toBe(200);
  await expectImage(replacement);
  const openFoodFacts = "https://images.openfoodfacts.org/images/products/544/900/000/0996/front_en.1129.400.jpg";
  expect((await request(path, "PUT", { ...product, alcoholByVolume: 5, imageUrl: openFoodFacts })).status).toBe(200);
  await expectImage(openFoodFacts);
  expect((await request(path, "PUT", { ...product, imageUrl: null })).status).toBe(200);
  await expectImage(null);
});

integrationTest("applies the latest saved price by Oslo date, and a voided price no longer applies", async () => {
  const name = "Price history " + crypto.randomUUID();
  const product = await request("", "POST", { ...sample, name, barcodes: [] });
  expect(product.status).toBe(201);
  const { id } = await product.json();
  const prices = "/" + id + "/prices";
  const search = "?q=" + encodeURIComponent(name);
  const { today } = await (await request(search)).json();
  const future = new Date(today);
  future.setUTCDate(future.getUTCDate() + 1);
  const effectiveDate = future.toISOString().slice(0, 10);
  const save = (body: unknown, key?: string) => request(prices, "POST", body, key);
  const voidPrice = (recordId: string, reason: string) => app.request(`/api/records/${recordId}/void`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }),
  });
  const currentPrice = async () => (await (await request(search)).json()).products[0].currentPriceMinor;

  expect((await save({ amountMinor: 5500, effectiveDate })).status).toBe(201);
  expect((await save({ amountMinor: 4000, effectiveDate: "2025-12-01" })).status).toBe(201);
  expect(await currentPrice()).toBe(4500);
  for (const bad of [{ amountMinor: -1, effectiveDate: today }, { amountMinor: 1.5, effectiveDate: today },
    { amountMinor: 100, effectiveDate: "2026-02-30" }, { amountMinor: 100 }, {}]) {
    expect((await save(bad)).status).toBe(400);
  }

  // The latest saved price for the same date wins.
  const key = crypto.randomUUID();
  const first = await save({ amountMinor: 5000, effectiveDate: today }, key);
  expect(first.status).toBe(201);
  const firstId = (await first.json()).id;
  expect(await (await save({ amountMinor: 5000, effectiveDate: today }, key)).json()).toEqual({ id: firstId });
  expect((await save({ amountMinor: 5100, effectiveDate: today }, key)).status).toBe(409);
  const second = await save({ amountMinor: 5200, effectiveDate: today });
  const secondId = (await second.json()).id;
  expect(await currentPrice()).toBe(5200);

  // Voiding through the generic void falls back to the earlier price and keeps the entry listed.
  expect((await voidPrice(secondId, "Wrong price")).status).toBe(200);
  expect((await voidPrice(secondId, "Again")).status).toBe(409);
  expect(await currentPrice()).toBe(5000);
  expect(await (await request(prices)).json()).toMatchObject([
    { amountMinor: 5500, effectiveDate, status: "saved" },
    { id: secondId, amountMinor: 5200, effectiveDate: today, status: "void", voidReason: "Wrong price", voidedAt: expect.any(String) },
    { id: firstId, amountMinor: 5000, effectiveDate: today, status: "saved", voidedAt: null },
    { amountMinor: 4500, effectiveDate: "2026-01-01", status: "saved" },
    { amountMinor: 4000, effectiveDate: "2025-12-01", status: "saved" },
  ]);
});

integrationTest("gives liquor a shot size that defaults to 40 ml and is editable", async () => {
  const name = "Shot size " + crypto.randomUUID();
  const liquor = { ...sample, name, kind: "liquor", shelf: null, container: null, volumeMl: 700, alcoholByVolume: 40, barcodes: [], initialPrice: { amountMinor: 3500, effectiveDate: "2025-01-01" } };
  const search = "?q=" + encodeURIComponent(name);
  const registered = await request("", "POST", liquor);
  expect(registered.status).toBe(201);
  const { id } = await registered.json();
  expect(await (await request(search)).json()).toMatchObject({ products: [{ pourMl: 40, currentPriceMinor: 3500 }] });
  expect((await request("/" + id, "PUT", { ...liquor, pourMl: 20 })).status).toBe(200);
  expect(await (await request(search)).json()).toMatchObject({ products: [{ pourMl: 20 }] });
  for (const pourMl of [0, 1.5, 1001, "4"]) expect((await request("/" + id, "PUT", { ...liquor, pourMl })).status).toBe(400);
  const unit = await request("", "POST", { ...sample, name: "Unit " + name, barcodes: [], pourMl: 40 });
  expect(unit.status).toBe(201);
  expect(await (await request("?q=" + encodeURIComponent("Unit " + name))).json()).toMatchObject({ products: [{ pourMl: null }] });
});

integrationTest("saves optional catalogue descriptions and product links and preserves omitted fields", async () => {
  const name = "Product details " + crypto.randomUUID();
  const product = { ...sample, name, barcodes: [] };
  const description = "En frisk äppeldryck. Serveras kall.";
  const productUrl = "https://example.com/drinks/apple";
  const created = await request("", "POST", { ...product, description: " " + description, productUrl });
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const path = "/" + id;
  const search = "?q=" + encodeURIComponent(name);
  expect((await request(path, "PUT", product)).status).toBe(200);
  expect((await request(path, "PUT", { ...product, productUrl: "javascript:alert(1)" })).status).toBe(400);
  expect((await request(path, "PUT", { ...product, description: "a".repeat(501) })).status).toBe(400);
  expect(await (await request(search)).json()).toMatchObject({ products: [{ id, description, productUrl }] });
  const fridge = await (await request("/fridge")).json();
  const drink = fridge.find((entry: { id: string }) => entry.id === id);
  expect(drink).toMatchObject({ description, productUrl });
  expect(drink).not.toHaveProperty("barcodes");
  expect(drink).not.toHaveProperty("purchasePriceMinor");
  expect(drink).not.toHaveProperty("expectedStock");
  expect((await request(path, "PUT", { ...product, description: null, productUrl: null })).status).toBe(200);
  expect(await (await request(search)).json()).toMatchObject({ products: [{ id, description: null, productUrl: null }] });
});

integrationTest("concurrent registration retries reuse the product and its initial price until the key expires", async () => {
  const name = "Retried registration " + crypto.randomUUID();
  const body = { ...sample, name, barcodes: [] };
  const key = crypto.randomUUID();
  const send = () => request("", "POST", body, key);
  const [first, retry] = await Promise.all([send(), send()]);
  expect([first.status, retry.status]).toEqual([201, 201]);
  const saved = await first.json();
  expect(await retry.json()).toEqual(saved);
  expect((await request("", "POST", { ...body, name: name + " changed" }, key)).status).toBe(409);
  const prices = await request(`/${saved.id}/prices`);
  expect(await prices.json()).toMatchObject([{ amountMinor: sample.initialPrice.amountMinor }]);

  // Move this fixture beyond the retry window without waiting for the server clock.
  await client!`update klokkylen.inventory_operations set expires_at = clock_timestamp() - interval '1 second' where key = ${key}`;
  const afterExpiry = await send();
  expect(afterExpiry.status).toBe(201);
  expect((await afterExpiry.json()).id).not.toBe(saved.id);
});

integrationTest("catalogue and fridge read the applicable Oslo price using PostgreSQL time", async () => {
  const name = "Clock-safe price " + crypto.randomUUID();
  const { today } = await (await request()).json();
  const response = await request("", "POST", { ...sample, name, barcodes: [],
    initialPrice: { effectiveDate: today, amountMinor: 2300 },
  });
  expect(response.status).toBe(201);
  const { id } = await response.json();

  setSystemTime(new Date("2000-01-01T00:00:00Z"));
  try {
    const catalogue = await (await request("?q=" + encodeURIComponent(name))).json();
    expect(catalogue).toMatchObject({ today, products: [{ id, currentPriceMinor: 2300 }] });
    const fridge = await (await request("/fridge")).json();
    expect(fridge.find((product: { id: string }) => product.id === id)).toMatchObject({ currentPriceMinor: 2300 });
  } finally {
    setSystemTime();
  }
});
