import { containers, maxProductDescriptionLength, maxProductImageUrlLength, maxProductTagLength, maxProductTags, maxProductUrlLength, matchesProductImageSource, productImageSource, productKinds, productTagKey, shelves } from "@klokkylen/contracts/catalogue";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import type { Price, ProductDetails } from "@klokkylen/contracts/catalogue";

import { RequestError, readText } from "../http-input";

function isOneOf<T>(values: readonly T[], value: unknown): value is T {
  return values.some((option) => option === value);
}

function readImageUrl(value: unknown, source: ReturnType<typeof productImageSource>) {
  if (value === undefined || value === null) return value;
  const text = readText(value, "Image URL", maxProductImageUrlLength);
  const url = URL.parse(text);
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw new RequestError("Enter a direct HTTPS image URL.");
  }
  if (!matchesProductImageSource(url, source)) {
    throw new RequestError(`Ange en direkt bildlänk från ${source} eller Open Food Facts.`);
  }
  return url.href;
}

function readProductUrl(value: unknown) {
  if (value === undefined || value === null) return value;
  const url = URL.parse(readText(value, "Produktlänk", maxProductUrlLength));
  if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new RequestError("Ange en giltig produktlänk med HTTPS eller HTTP.");
  }
  return url.href;
}

function readLevel(value: unknown) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > maxStockQuantity) {
    throw new RequestError("Ange nivåer som hela tal från 0.");
  }
  return value;
}

function readTags(value: unknown) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > maxProductTags) {
    throw new RequestError(`Enter up to ${maxProductTags} tags.`);
  }
  const names = new Map<string, string>();
  for (const item of value) {
    const name = readText(item, "Tag", maxProductTagLength);
    if (/[\r\n]/.test(name)) throw new RequestError("Enter each tag on one line.");
    const key = productTagKey(name);
    if (!names.has(key)) names.set(key, name);
  }
  // Use the same insertion order when concurrent requests create overlapping tags.
  return [...names].sort(([left], [right]) => left < right ? -1 : 1).map(([key, name]) => ({ key, name }));
}

export function readProduct(
  input: Record<string, unknown>,
  existing?: Pick<ProductDetails, "kind" | "alcoholByVolume" | "imageUrl">,
): Omit<ProductDetails, "description" | "imageUrl" | "productUrl" | "purchasePriceMinor" | "tags"> & {
  description?: string | null;
  imageUrl?: string | null;
  productUrl?: string | null;
  defaultPurchasePriceMinor?: number | null;
  tagEntries: ReturnType<typeof readTags>;
} {
  const name = readText(input.name, "Name", 160);
  const { kind, container, shelf, description } = input;
  if (!isOneOf(productKinds, kind)) throw new RequestError("Choose a product kind.");
  if (kind === "unit" && !isOneOf(containers, container)) throw new RequestError("Choose a container.");
  if (kind === "unit" && !isOneOf(shelves, shelf)) throw new RequestError("Choose a shelf.");
  if (kind === "liquor" && shelf != null) throw new RequestError("Liquor has no shelf.");
  const { volumeMl = null, alcoholByVolume = null, purchasePriceMinor: defaultPurchasePriceMinor } = input;
  if (defaultPurchasePriceMinor != null && (
    typeof defaultPurchasePriceMinor !== "number" || !Number.isInteger(defaultPurchasePriceMinor) ||
    defaultPurchasePriceMinor < 0 || defaultPurchasePriceMinor > maxStockQuantity
  )) {
    throw new RequestError("Ange ett giltigt inköpspris i SEK.");
  }
  const minLevel = readLevel(input.minLevel);
  const parLevel = readLevel(input.parLevel);
  if (kind === "liquor" && (minLevel !== null || parLevel !== null)) {
    throw new RequestError("Miniminivå och påfyllningsnivå gäller bara drycker som säljs per burk eller flaska.");
  }
  if (parLevel !== null && parLevel <= (minLevel ?? 0)) {
    throw new RequestError("Påfyllningsnivån måste vara högre än miniminivån.");
  }
  if (volumeMl !== null && (
    typeof volumeMl !== "number" || !Number.isInteger(volumeMl) || volumeMl < 1 || volumeMl > 2147483647
  )) {
    throw new RequestError("Enter a positive drink volume in whole millilitres.");
  }
  if (alcoholByVolume !== null && (
    typeof alcoholByVolume !== "number" || !/^\d+(\.\d{1,2})?$/.test(String(alcoholByVolume)) || alcoholByVolume > 100
  )) {
    throw new RequestError("Enter ABV from 0 to 100% with up to two decimal places.");
  }
  if (shelf === "alcohol-free" && alcoholByVolume !== 0) {
    throw new RequestError("The Alcohol-free shelf requires 0% ABV.");
  }
  if (!Array.isArray(input.barcodes) || input.barcodes.length > 100) {
    throw new RequestError("Enter up to 100 barcodes.");
  }
  const barcodes = input.barcodes.map((value: unknown) => {
    const barcode = readText(value, "Barcode", 128);
    if (/[\r\n]/.test(barcode)) throw new RequestError("Enter each barcode on one line.");
    return barcode;
  });
  if (new Set(barcodes).size !== barcodes.length) {
    throw new RequestError("Enter each barcode once.");
  }
  const source = productImageSource(kind, alcoholByVolume);
  const imageUrl = input.imageUrl === undefined ? existing?.imageUrl : input.imageUrl;
  const unchangedImage = existing && imageUrl === existing.imageUrl &&
    source === productImageSource(existing.kind, existing.alcoholByVolume);
  return {
    name,
    description: description == null ? description : readText(description, "Beskrivning", maxProductDescriptionLength),
    kind,
    container: kind === "unit" && isOneOf(containers, container) ? container : null,
    shelf: isOneOf(shelves, shelf) ? shelf : null,
    volumeMl,
    alcoholByVolume,
    imageUrl: unchangedImage ? undefined : readImageUrl(imageUrl, source),
    productUrl: readProductUrl(input.productUrl),
    defaultPurchasePriceMinor,
    minLevel,
    parLevel,
    barcodes,
    tagEntries: readTags(input.tags),
  };
}

export function readPrice(input: Record<string, unknown>): Price {
  const { amountMinor, effectiveDate } = input;
  if (typeof amountMinor !== "number" || !Number.isInteger(amountMinor) || amountMinor < 0 || amountMinor > 2147483647) {
    throw new RequestError("Enter a valid selling price in SEK.");
  }
  if (typeof effectiveDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || effectiveDate < "0001-01-01") {
    throw new RequestError("Enter a valid effective date.");
  }
  const date = new Date(effectiveDate);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== effectiveDate) {
    throw new RequestError("Enter a valid effective date.");
  }
  return { amountMinor, effectiveDate };
}
