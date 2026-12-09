import { queryOptions } from "@tanstack/react-query";
import type { HistoryEventPage, HistoryRange, InventoryHistory } from "@klokkylen/contracts/history";
import { apiRequest } from "~/shared/api";

export const historyQueryKey = ["history"] as const;

export function inventoryHistoryQuery(range: HistoryRange) {
  return queryOptions({
    queryKey: [...historyQueryKey, range],
    queryFn: ({ signal }) => apiRequest<InventoryHistory>(`/history?range=${range}`, "Det gick inte att läsa in lagerhistoriken.", { signal }),
  });
}

export type EventLogSearch = { range: HistoryRange; at?: string; older?: string; newer?: string; scope?: "liquor" };

export function historyEventsQuery({ range, at, older, newer, scope }: EventLogSearch) {
  const params = new URLSearchParams({ range });
  if (scope) params.set("scope", scope);
  if (at) params.set("at", at);
  if (older) params.set("older", older);
  if (newer) params.set("newer", newer);
  return queryOptions({
    queryKey: [...historyQueryKey, "events", params.toString()],
    queryFn: ({ signal }) => apiRequest<HistoryEventPage>(`/history/events?${params}`, "Det gick inte att läsa in lagerhändelser.", { signal }),
  });
}
