import { containers, productKinds, shelves } from "../../../../shared/catalogue";
import type { Price, ProductDetails } from "../../../../shared/catalogue";

export class CatalogueError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 400) {
    super(message);
  }
}

function isOneOf<T>(values: readonly T[], value: unknown): value is T {
  return values.some((option) => option === value);
}

export function readText(value: unknown, label: string, limit: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit || value.includes("\0")) {
    throw new CatalogueError(`${label} must contain 1 to ${limit} characters.`);
  }
  return value.trim();
}

export function readObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CatalogueError("Send a JSON object.");
  }
  return value as Record<string, unknown>;
}

export function readProduct(input: Record<string, unknown>): ProductDetails {
  const name = readText(input.name, "Name", 160);
  const { kind, container, shelf } = input;
  if (!isOneOf(productKinds, kind)) throw new CatalogueError("Choose a product kind.");
  if (kind === "unit" && !isOneOf(containers, container)) throw new CatalogueError("Choose a container.");
  if (kind === "unit" && !isOneOf(shelves, shelf)) throw new CatalogueError("Choose a shelf.");
  if (kind === "liquor" && shelf != null) throw new CatalogueError("Liquor has no shelf.");
  const { volumeMl = null, alcoholByVolume = null } = input;
  if (volumeMl !== null && (
    typeof volumeMl !== "number" || !Number.isInteger(volumeMl) || volumeMl < 1 || volumeMl > 2147483647
  )) {
    throw new CatalogueError("Enter a positive drink volume in whole millilitres.");
  }
  if (alcoholByVolume !== null && (
    typeof alcoholByVolume !== "number" || !/^\d+(\.\d{1,2})?$/.test(String(alcoholByVolume)) || alcoholByVolume > 100
  )) {
    throw new CatalogueError("Enter ABV from 0 to 100% with up to two decimal places.");
  }
  if (shelf === "alcohol-free" && alcoholByVolume !== 0) {
    throw new CatalogueError("The Alcohol-free shelf requires 0% ABV.");
  }
  if (!Array.isArray(input.barcodes) || input.barcodes.length > 100) {
    throw new CatalogueError("Enter up to 100 barcodes.");
  }
  const barcodes = input.barcodes.map((value: unknown) => {
    const barcode = readText(value, "Barcode", 128);
    if (/[\r\n]/.test(barcode)) throw new CatalogueError("Enter each barcode on one line.");
    return barcode;
  });
  if (new Set(barcodes).size !== barcodes.length) {
    throw new CatalogueError("Enter each barcode once.");
  }
  return {
    name,
    kind,
    container: kind === "unit" && isOneOf(containers, container) ? container : null,
    shelf: isOneOf(shelves, shelf) ? shelf : null,
    volumeMl,
    alcoholByVolume,
    barcodes,
  };
}

export function readPrice(input: Record<string, unknown>): Price {
  const { amountMinor, effectiveDate } = input;
  if (typeof amountMinor !== "number" || !Number.isInteger(amountMinor) || amountMinor < 0 || amountMinor > 2147483647) {
    throw new CatalogueError("Enter a valid selling price in SEK.");
  }
  if (typeof effectiveDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || effectiveDate < "0001-01-01") {
    throw new CatalogueError("Enter a valid effective date.");
  }
  const date = new Date(effectiveDate);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== effectiveDate) {
    throw new CatalogueError("Enter a valid effective date.");
  }
  return { amountMinor, effectiveDate };
}
