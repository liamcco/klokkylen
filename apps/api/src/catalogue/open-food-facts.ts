import type { BarcodeSuggestion } from "@klokkylen/contracts/catalogue";

export const openFoodFactsImagePrefix = "https://images.openfoodfacts.org/images/products/";
const fields = "product_name,quantity,product_quantity,product_quantity_unit,nutriments,image_front_url,packaging_tags,categories_tags";
const millilitres: Record<string, number> = { ml: 1, cl: 10, l: 1000 };

const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
const tags = (value: unknown) => Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];
function number(value: unknown) {
  const parsed = typeof value === "string" ? Number(value.replace(",", ".")) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
}

function readVolumeMl(product: Record<string, unknown>) {
  const amount = number(product.product_quantity);
  const unit = text(product.product_quantity_unit)?.toLowerCase() ?? "";
  let volume = amount !== null && unit in millilitres ? amount * millilitres[unit]! : null;
  const stated = /(\d+(?:[.,]\d+)?)\s*(ml|cl|l)\b/i.exec(text(product.quantity) ?? "");
  if (volume === null && stated) volume = number(stated[1])! * millilitres[stated[2]!.toLowerCase()]!;
  return volume !== null && volume >= 1 ? Math.round(volume) : null;
}

/** Maps an Open Food Facts product to catalogue fields, dropping anything the catalogue would reject. */
export function readOpenFoodFactsProduct(product: Record<string, unknown>): BarcodeSuggestion {
  const nutriments = product.nutriments && typeof product.nutriments === "object"
    ? product.nutriments as Record<string, unknown> : {};
  const statedAbv = number(nutriments.alcohol_100g ?? nutriments.alcohol);
  let alcoholByVolume = statedAbv !== null && statedAbv >= 0 && statedAbv <= 100 ? Math.round(statedAbv * 100) / 100 : null;
  const categories = tags(product.categories_tags);
  const has = (...names: string[]) => names.some((name) => categories.includes(name));
  let shelf: BarcodeSuggestion["shelf"] = has("en:ciders", "en:hard-seltzers") ? "cider-seltzer"
    : has("en:beers") ? "beer" : categories.length ? "other" : null;
  // The alcohol-free shelf requires exactly 0 %, so low-alcohol beers stay on the beer shelf.
  if ((alcoholByVolume ?? 0) === 0 && has("en:non-alcoholic-beverages", "en:non-alcoholic-beers", "en:alcohol-free-beers")) {
    shelf = "alcohol-free";
    alcoholByVolume = 0;
  }
  const packaging = tags(product.packaging_tags);
  const image = text(product.image_front_url);
  return {
    name: text(product.product_name),
    volumeMl: readVolumeMl(product),
    alcoholByVolume,
    imageUrl: image?.startsWith(openFoodFactsImagePrefix) ? image : null,
    container: packaging.some((tag) => /[:-]cans?$/.test(tag)) ? "can"
      : packaging.some((tag) => /[:-]bottles?$/.test(tag)) ? "bottle" : null,
    shelf,
  };
}

/** Returns null when Open Food Facts doesn't know the barcode, and throws when it can't be reached. */
export async function lookupBarcode(barcode: string, request: typeof fetch = fetch) {
  const response = await request(`https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=${fields}`, {
    headers: { "User-Agent": "Klokkylen/1.0" },
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Open Food Facts answered ${response.status}.`);
  const body = await response.json() as { status?: number; product?: unknown };
  return body.status === 1 && body.product && typeof body.product === "object"
    ? readOpenFoodFactsProduct(body.product as Record<string, unknown>)
    : null;
}
