import { parseStockPurchaseBody } from "@klokkylen/contracts/stock-purchase-wire";
import { RequestError } from "../http-input";

export function readStockPurchaseBody(body: Record<string, unknown>) {
  const result = parseStockPurchaseBody(body);
  if ("error" in result) throw new RequestError(result.error, result.status);
  return result.value;
}
