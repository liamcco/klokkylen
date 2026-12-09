import { queryOptions } from "@tanstack/react-query";
import type { HistoryActorOption, HistoryEventFilters, HistoryEventPage, HistoryRange, InventoryHistory } from "@klokkylen/contracts/history";
import { apiRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export const historyQueryKey = ["history"] as const;

export function inventoryHistoryQuery(range: HistoryRange) {
  return queryOptions({
    queryKey: [...historyQueryKey, "inventory", range],
    ...pageQueryRefresh,
    queryFn: ({ signal }) => apiRequest<InventoryHistory>(`/history?range=${range}`, "Det gick inte att läsa in lagerhistoriken.", { signal }),
  });
}

export type EventLogSearch = HistoryEventFilters & { range: HistoryRange; at?: string; older?: string; newer?: string; scope?: "liquor" };

const historyEventsKey = [...historyQueryKey, "events"] as const;

export function historyEventsQuery(search: EventLogSearch) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (Array.isArray(value)) value.forEach((item) => params.append(key, item));
    else if (value !== undefined) params.set(key, value);
  }
  return queryOptions({
    queryKey: [...historyEventsKey, search] as const,
    ...pageQueryRefresh,
    placeholderData: (previous: HistoryEventPage | undefined, query) =>
      query?.queryKey[2].productId === search.productId ? previous : undefined,
    queryFn: ({ signal }) => apiRequest<HistoryEventPage>(`/history/events?${params}`, "Det gick inte att läsa in lagerhändelser.", { signal }),
  });
}

export const historyActorsQuery = queryOptions({
  queryKey: [...historyQueryKey, "actors"],
  staleTime: pageQueryRefresh.staleTime,
  queryFn: ({ signal }) => apiRequest<HistoryActorOption[]>("/history/events/actors", "Det gick inte att läsa in personer.", { signal }),
});
