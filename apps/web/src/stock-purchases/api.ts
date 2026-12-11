import { queryOptions } from "@tanstack/react-query";
import {
  stockPurchasePaths,
  type SaveStockPurchaseBody,
  type StockPurchaseErrorCode,
} from "@klokkylen/contracts/stock-purchases";
import { isStockPurchase, isStockPurchaseList } from "@klokkylen/contracts/stock-purchase-wire";
import { ApiError, apiRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { pageQueryRefresh } from "~/shared/page-query";

const fallback = "Det gick inte att nå inköpen. Försök igen.";

const messages: ReadonlyMap<string, string> = new Map<StockPurchaseErrorCode, string>([
  ["OPERATION_KEY_CONFLICT", "Sparförsöket matchar en tidigare begäran. Kontrollera inköpen innan du försöker igen."],
  ["INVALID_INPUT", "Kontrollera inköpets uppgifter och försök igen."],
  ["NOT_FOUND", "Inköpet eller drycken finns inte."],
  ["FUTURE_EFFECTIVE_TIME", "Ankomsttiden kan vara högst fem minuter fram i tiden."],
  ["REASON_REQUIRED", "Ange en anledning när ankomsttiden är mer än 7 dagar bakåt i tiden."],
  ["RECORD_ALREADY_VOID", "Inköpet är redan makulerat."],
]);

async function stockPurchaseRequest<T>(path: string, init?: RequestInit) {
  try {
    return await apiRequest<T>(stockPurchasePaths.base + path, fallback, init);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(fallback, { cause: error });
    if (!(error instanceof ApiError)) throw error;
    const message = messages.get(error.code ?? "") ?? (error.status === 401 || error.status === 403 ? error.message : fallback);
    throw new ApiError(message, error.status, error.code);
  }
}

async function validatedStockPurchase<T>(path: string, check: (value: unknown) => value is T, init?: RequestInit): Promise<T> {
  const invalidResponse = () => new ApiError("Det gick inte att läsa inköpets uppgifter. Försök igen.", 502, "INVALID_RESPONSE");
  let data: unknown;
  try {
    data = await stockPurchaseRequest(path, init);
  } catch (error) {
    if (error instanceof SyntaxError) throw invalidResponse();
    throw error;
  }
  if (!check(data)) throw invalidResponse();
  return data;
}

export const stockPurchasesQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["stock-purchases"],
  queryFn: ({ signal }) => validatedStockPurchase("", isStockPurchaseList, { signal }),
});

export function stockPurchaseQuery(id: string) {
  return queryOptions({
    queryKey: [...stockPurchasesQuery.queryKey, id],
    queryFn: ({ signal }) => validatedStockPurchase(
      stockPurchasePaths.detail.replace(":id", encodeURIComponent(id)), isStockPurchase, { signal },
    ),
    staleTime: pageQueryRefresh.staleTime,
  });
}

export function saveStockPurchase(body: SaveStockPurchaseBody) {
  return submitInventoryOperation(stockPurchasePaths.base, body,
    (request) => validatedStockPurchase("", isStockPurchase, request));
}
