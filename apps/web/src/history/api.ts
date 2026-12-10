import { queryOptions } from "@tanstack/react-query";
import type { HistoryRange, InventoryHistory } from "@klokkylen/contracts/history";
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
