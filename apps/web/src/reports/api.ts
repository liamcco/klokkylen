import { queryOptions } from "@tanstack/react-query";
import type { PendingEmptyReport } from "@klokkylen/contracts/stock-counts";
import { apiRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export function reportRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/reports" + path, "Det gick inte att nå rapporterna. Försök igen.", init);
}

export const pendingReportsQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["empty-reports"],
  queryFn: ({ signal }) => reportRequest<PendingEmptyReport[]>("", { signal }),
});
