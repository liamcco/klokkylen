import { queryOptions } from "@tanstack/react-query";
import type { StockPurchase, StockPurchaseSummary } from "@klokkylen/contracts/stock-purchases";
import { apiRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export function stockPurchaseRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/stock-purchases" + path, "Det gick inte att nå inköpen. Försök igen.", init);
}

export const stockPurchasesQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["stock-purchases"],
  queryFn: ({ signal }) => stockPurchaseRequest<StockPurchaseSummary[]>("", { signal }),
});

export function stockPurchaseQuery(id: string) {
  return queryOptions({
    queryKey: [...stockPurchasesQuery.queryKey, id],
    queryFn: ({ signal }) => stockPurchaseRequest<StockPurchase>(`/${id}`, { signal }),
    staleTime: pageQueryRefresh.staleTime,
  });
}
