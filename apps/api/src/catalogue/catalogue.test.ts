import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import { createApp } from "../app";

const databaseUrl = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl) : undefined;
const app = createApp(client);
const integrationTest = test.skipIf(!client);

afterAll(async () => client?.end());

function request(path = "", method = "GET", body?: unknown) {
  return app.request("/api/products" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const sample = {
  kind: "unit",
  shelf: "cider-seltzer",
  container: "can",
  initialPrice: { amountMinor: 4500, effectiveDate: "2026-01-01" },
};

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

integrationTest("validates product kind, shelf and barcode type", async () => {
  const name = "Test liquor " + crypto.randomUUID();
  const liquor = { ...sample, name, kind: "liquor", container: "bottle", barcodes: [] };
  expect((await request("", "POST", liquor)).status).toBe(400);
  expect((await request("", "POST", { ...liquor, shelf: null, barcodes: [123] })).status).toBe(400);
  expect((await request("", "POST", { ...liquor, shelf: null, barcodes: ["0001\n0002"] })).status).toBe(400);
  expect((await request("", "POST", { ...liquor, shelf: null })).status).toBe(201);
  expect(await (await request("?q=" + encodeURIComponent(name))).json()).toMatchObject({
    products: [{ name, kind: "liquor", shelf: null, container: "bottle" }],
  });
  expect((await request("/invalid/prices")).status).toBe(404);
});

integrationTest("schedules future prices and corrects an earlier price with an audit history", async () => {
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
  expect((await request(prices, "POST", { amountMinor: 5500, effectiveDate })).status).toBe(201);
  expect((await request(prices, "POST", { amountMinor: 5600, effectiveDate })).status).toBe(409);
  expect((await request(prices, "POST", { amountMinor: 4000, effectiveDate: "2025-12-01" })).status).toBe(201);
  expect(await (await request(search)).json()).toMatchObject({ products: [{ currentPriceMinor: 4500 }] });

  const history = await (await request(prices)).json();
  const original = history.find((entry: { effectiveDate: string }) => entry.effectiveDate === "2026-01-01");
  const corrections = prices + "/" + original.id + "/corrections";
  const correction = { amountMinor: 4200, effectiveDate: "2025-12-31", revision: original.revision, reason: "Corrected menu price" };
  expect((await request(corrections, "POST", { ...correction, reason: "" })).status).toBe(400);
  expect((await request(corrections, "POST", correction)).status).toBe(201);
  expect((await request(corrections, "POST", correction)).status).toBe(409);
  expect(await (await request(search)).json()).toMatchObject({ products: [{ currentPriceMinor: 4200 }] });

  expect((await request(prices, "POST", { amountMinor: 5000, effectiveDate: today })).status).toBe(201);
  expect(await (await request(search)).json()).toMatchObject({ products: [{ currentPriceMinor: 5000 }] });
  expect(await (await request(prices)).json()).toMatchObject([
    { amountMinor: 5500, effectiveDate, corrections: [] },
    { amountMinor: 5000, effectiveDate: today, corrections: [] },
    {
      amountMinor: 4200,
      effectiveDate: "2025-12-31",
      corrections: [{
        previousAmountMinor: 4500,
        previousEffectiveDate: "2026-01-01",
        reason: "Corrected menu price",
        correctedBy: null,
        correctedAt: expect.any(String),
      }],
    },
    { amountMinor: 4000, effectiveDate: "2025-12-01", corrections: [] },
  ]);
});
