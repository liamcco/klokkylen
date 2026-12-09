import { queryOptions } from "@tanstack/react-query";
import type { HistoryEventPage, HistoryRange, InventoryHistory } from "@klokkylen/contracts/history";
import { apiRequest } from "~/shared/api";

export const historyQueryKey = ["history"] as const;

export function inventoryHistoryQuery(range: HistoryRange) {
  return queryOptions({
    queryKey: [...historyQueryKey, "inventory", range],
    staleTime: 60_000,
    queryFn: ({ signal }) => apiRequest<InventoryHistory>(`/history?range=${range}`, "Det gick inte att läsa in lagerhistoriken.", { signal }),
  });
}

export type EventLogSearch = { range: HistoryRange; at?: string; older?: string; newer?: string; scope?: "liquor" };

const historyEventsKey = [...historyQueryKey, "events"] as const;

export function historyEventsQuery({ range, at, older, newer, scope }: EventLogSearch) {
  const params = new URLSearchParams({ range });
  if (scope) params.set("scope", scope);
  if (at) params.set("at", at);
  if (older) params.set("older", older);
  if (newer) params.set("newer", newer);
  return queryOptions({
    queryKey: [...historyEventsKey, { range, at, scope, older, newer }],
    staleTime: 30_000,
    placeholderData: (previous: HistoryEventPage | undefined, previousQuery): HistoryEventPage | undefined => {
      const search = previousQuery?.queryKey[2];
      return typeof search === "object" && search.scope === scope && search.at === at ? previous : undefined;
    },
    queryFn: ({ signal }) => apiRequest<HistoryEventPage>(`/history/events?${params}`, "Det gick inte att läsa in lagerhändelser.", { signal }),
  });
}
