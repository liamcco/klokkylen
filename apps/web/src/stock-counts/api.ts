import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { StockCountSummary } from "../../../../shared/stock-counts";
import { apiRequest } from "~/shared/api";
import { pendingReportsQuery } from "../reports/api";

export function stockCountRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/stock-counts" + path, "Det gick inte att nå inventeringarna. Försök igen.", init);
}

export const stockCountsQuery = queryOptions({
  queryKey: ["stock-counts"],
  queryFn: ({ signal }) => stockCountRequest<StockCountSummary[]>("", { signal }),
});

export async function refreshStock(queryClient: QueryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["stock-counts"] }),
    queryClient.invalidateQueries({ queryKey: pendingReportsQuery.queryKey }),
    queryClient.invalidateQueries({ queryKey: ["products"] }),
    queryClient.invalidateQueries({ queryKey: ["fridge"] }),
    queryClient.invalidateQueries({ queryKey: ["history"] }),
    queryClient.invalidateQueries({ queryKey: ["valuation"] }),
    queryClient.invalidateQueries({ queryKey: ["liquor"] }),
  ]);
}
