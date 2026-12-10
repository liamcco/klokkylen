import { maxStockQuantity, type StockObservation } from "@klokkylen/contracts/stock-counts";
import { parseStockCountBody, parseStockObservation } from "@klokkylen/contracts/stock-count-wire";
import { RequestError, readText } from "../http-input";

export function readStockCountBody(body: Record<string, unknown>) {
  const result = parseStockCountBody(body);
  if ("error" in result) throw new RequestError(result.error, result.status);
  return result.value;
}

export function readOpeningUnitCost(value: unknown) {
  if (value === undefined || value === null) return value;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > maxStockQuantity) {
    throw new RequestError("Enter a valid opening unit cost or leave it unknown.");
  }
  return value;
}

export function readObservation(body: Record<string, unknown>): StockObservation {
  const result = parseStockObservation(body);
  if ("error" in result) throw new RequestError(result.error);
  return result.value;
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
