import { maxStockQuantity, type StockObservation } from "@klokkylen/contracts/stock-counts";
import { RequestError, readEventTime, readObject, readText, recordId } from "../http-input";

export function readCountedAt(value: unknown) {
  return value === undefined ? undefined : readEventTime(value, "counted-at time");
}

export function readOpeningUnitCost(value: unknown) {
  if (value === undefined || value === null) return value;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > maxStockQuantity) {
    throw new RequestError("Enter a valid opening unit cost or leave it unknown.");
  }
  return value;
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

export function readCorrection(body: Record<string, unknown>) {
  const { revision } = body;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1 || revision > maxStockQuantity) {
    throw new RequestError("Enter a valid stock count revision.");
  }
  const observation = readObservation(body);
  return {
    quantity: observation.quantity,
    note: body.note === undefined ? undefined : observation.note,
    openingUnitCostMinor: readOpeningUnitCost(body.openingUnitCostMinor),
    reason: body.reason == null ? null : readText(body.reason, "Correction reason", 1000),
    revision,
  };
}
