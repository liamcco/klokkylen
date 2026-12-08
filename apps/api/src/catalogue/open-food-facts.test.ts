import { expect, test } from "bun:test";
import { lookupBarcode, readOpenFoodFactsProduct } from "./open-food-facts";

test("maps a soft drink to the alcohol-free shelf with 0 % alcohol", () => {
  expect(readOpenFoodFactsProduct({
    product_name: " Coca-Cola Original ",
    product_quantity: 330,
    product_quantity_unit: "ml",
    image_front_url: "https://images.openfoodfacts.org/images/products/544/900/000/0996/front_en.1129.400.jpg",
    packaging_tags: ["en:aluminium-can"],
    categories_tags: ["en:beverages", "en:non-alcoholic-beverages", "en:sodas"],
    nutriments: {},
  })).toEqual({
    name: "Coca-Cola Original",
    volumeMl: 330,
    alcoholByVolume: 0,
    imageUrl: "https://images.openfoodfacts.org/images/products/544/900/000/0996/front_en.1129.400.jpg",
    container: "can",
    shelf: "alcohol-free",
  });
});

test("maps a beer, reads volume from the stated quantity and drops foreign images", () => {
  expect(readOpenFoodFactsProduct({
    product_name: "Lager",
    quantity: "50 cl",
    image_front_url: "https://example.com/beer.jpg",
    packaging_tags: ["en:glass-bottle"],
    categories_tags: ["en:alcoholic-beverages", "en:beers"],
    nutriments: { alcohol_100g: "5.25" },
  })).toEqual({ name: "Lager", volumeMl: 500, alcoholByVolume: 5.25, imageUrl: null, container: "bottle", shelf: "beer" });
});

test("keeps unknown fields empty", () => {
  expect(readOpenFoodFactsProduct({ nutriments: { alcohol_100g: 140 } })).toEqual({
    name: null, volumeMl: null, alcoholByVolume: null, imageUrl: null, container: null, shelf: null,
  });
});

test("returns null for unknown barcodes and throws when Open Food Facts fails", async () => {
  const answer = (body: unknown, status = 200) => (async () => Response.json(body, { status })) as unknown as typeof fetch;
  expect(await lookupBarcode("7310070960017", answer({ status: 0, status_verbose: "product not found" }))).toBeNull();
  expect(await lookupBarcode("7310070960017", answer({ status: 0 }, 404))).toBeNull();
  await expect(lookupBarcode("7310070960017", answer({}, 503))).rejects.toThrow();
  expect(await lookupBarcode("5449000000996", answer({ status: 1, product: { product_name: "Cola" } })))
    .toMatchObject({ name: "Cola" });
});
