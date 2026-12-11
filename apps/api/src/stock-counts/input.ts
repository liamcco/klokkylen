import { parseStockCountBody, parseStockObservation, type StockObservation } from "@klokkylen/contracts/stock-count-wire";
import { RequestError } from "../http-input";

export function readStockCountBody(body: Record<string, unknown>) {
  const result = parseStockCountBody(body);
  if ("error" in result) throw new RequestError(result.error, result.status);
  return result.value;
}

export function readObservation(body: Record<string, unknown>): StockObservation {
  const result = parseStockObservation(body);
  if ("error" in result) throw new RequestError(result.error);
  return result.value;
}
