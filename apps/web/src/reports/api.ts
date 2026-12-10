import { queryOptions } from "@tanstack/react-query";
import { isJsonObject, isRecordId } from "@klokkylen/contracts/http-values";
import type { PendingEmptyReport } from "@klokkylen/contracts/stock-counts";
import { ApiError, apiRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { pageQueryRefresh } from "~/shared/page-query";

export const pendingReportsQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["empty-reports"],
  queryFn: ({ signal }) =>
    apiRequest<PendingEmptyReport[]>("/reports", "Det gick inte att nå rapporterna. Försök igen.", { signal }),
});

export type Resolution = { decision: "confirmed" } | { decision: "denied"; quantity: number };

export function resolveReport(id: string, resolution: Resolution) {
  const path = `/reports/${encodeURIComponent(id)}/resolution`;
  return submitInventoryOperation(path, resolution, async (request) => {
    const saved = await apiRequest<unknown>(path, "Det gick inte att spara inventeringen. Försök igen.", request);
    if (!isJsonObject(saved) || !isRecordId(saved.id)) {
      throw new ApiError("Det gick inte att läsa den sparade inventeringen. Försök igen.", 502, "INVALID_RESPONSE");
    }
    return { id: saved.id };
  });
}
