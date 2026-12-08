import { queryOptions } from "@tanstack/react-query";
import type { StockPurchaseSummary } from "../../../../shared/stock-purchases";
import { apiRequest } from "~/shared/api";

export function stockPurchaseRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/stock-purchases" + path, "Det gick inte att nå inköpen. Försök igen.", init);
}

export const stockPurchasesQuery = queryOptions({
  queryKey: ["stock-purchases"],
  queryFn: ({ signal }) => stockPurchaseRequest<StockPurchaseSummary[]>("", { signal }),
});
