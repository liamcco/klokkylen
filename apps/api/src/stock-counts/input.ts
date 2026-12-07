import { maxStockQuantity, type StockObservation } from "../../../../shared/stock-counts";
import { RequestError, readObject, readText, recordId } from "../http-input";

export function readCountedAt(value: unknown): Date | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    const datePart = value.slice(0, 10);
    const day = new Date(datePart);
    const countedAt = new Date(value);
    if (datePart >= "0001-01-01" && !Number.isNaN(day.valueOf()) &&
        day.toISOString().slice(0, 10) === datePart && !Number.isNaN(countedAt.valueOf())) {
      return countedAt;
    }
  }

  throw new RequestError("Enter a valid counted-at time with a time zone.");
}

export function readObservation({ quantity, note }: Record<string, unknown>): StockObservation {
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 0 || quantity > maxStockQuantity) {
    throw new RequestError("Enter a whole quantity of zero or more.");
  }

  return {
    quantity,
    note: note == null || (typeof note === "string" && !note.trim())
      ? null
      : readText(note, "Note", 1000),
  };
}

export function readCountItems(value: unknown) {
  if (!Array.isArray(value) || !value.length) throw new RequestError("Enter a quantity for at least one drink.");
  const items = value.map((entry: unknown) => {
    const item = readObject(entry);
    if (typeof item.productId !== "string") throw new RequestError("Choose a drink.");
    return { productId: recordId(item.productId), ...readObservation(item) };
  });
  if (new Set(items.map(({ productId }) => productId)).size !== items.length) {
    throw new RequestError("Enter each drink once per count.");
  }
  return items;
}
