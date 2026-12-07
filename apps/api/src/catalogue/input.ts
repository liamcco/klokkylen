import { containers, maxProductImageUrlLength, productKinds, shelves } from "../../../../shared/catalogue";
import type { Price, ProductDetails } from "../../../../shared/catalogue";

import { RequestError, readText } from "../http-input";

function isOneOf<T>(values: readonly T[], value: unknown): value is T {
  return values.some((option) => option === value);
}

function readImageUrl(value: unknown) {
  if (value === undefined || value === null) return value;
  const text = readText(value, "Image URL", maxProductImageUrlLength);
  const url = URL.parse(text);
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw new RequestError("Enter a direct HTTPS image URL.");
  }
  return url.href;
}

export function readProduct(input: Record<string, unknown>): Omit<ProductDetails, "imageUrl"> & { imageUrl?: string | null } {
  const name = readText(input.name, "Name", 160);
  const { kind, container, shelf } = input;
  if (!isOneOf(productKinds, kind)) throw new RequestError("Choose a product kind.");
  if (kind === "unit" && !isOneOf(containers, container)) throw new RequestError("Choose a container.");
  if (kind === "unit" && !isOneOf(shelves, shelf)) throw new RequestError("Choose a shelf.");
  if (kind === "liquor" && shelf != null) throw new RequestError("Liquor has no shelf.");
  const { volumeMl = null, alcoholByVolume = null } = input;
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
  return {
    name,
    kind,
    container: kind === "unit" && isOneOf(containers, container) ? container : null,
    shelf: isOneOf(shelves, shelf) ? shelf : null,
    volumeMl,
    alcoholByVolume,
    imageUrl: readImageUrl(input.imageUrl),
    barcodes,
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
