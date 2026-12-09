import { queryOptions } from "@tanstack/react-query";
import type { PendingEmptyReport } from "@klokkylen/contracts/stock-counts";
import { apiRequest } from "~/shared/api";

export function reportRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/reports" + path, "Det gick inte att nå rapporterna. Försök igen.", init);
}

export const pendingReportsQuery = queryOptions({
  staleTime: 30_000,
  queryKey: ["empty-reports"],
  queryFn: ({ signal }) => reportRequest<PendingEmptyReport[]>("", { signal }),
});
