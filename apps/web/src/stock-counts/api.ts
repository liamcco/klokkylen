import { queryOptions } from "@tanstack/react-query";
import {
  stockCountPaths,
  type CorrectStockCountBody,
  type SavedStockCount,
  type SaveStockCountBody,
  type StockCountCorrectionResult,
  type StockCountDetail,
  type StockCountErrorCode,
  type StockCountListItem,
  type ZeroCheckDrink,
} from "@klokkylen/contracts/stock-counts";
import { ApiError, apiRequest, jsonRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

const fallback = "Det gick inte att nå inventeringarna. Försök igen.";

const messages: ReadonlyMap<string, string> = new Map<StockCountErrorCode, string>([
  ["INVALID_INPUT", "Kontrollera inventeringens uppgifter och försök igen."],
  ["NOT_FOUND", "Inventeringen eller drycken finns inte."],
  ["STALE_REVISION", "Inventeringen har ändrats. Stäng korrigeringen och öppna den igen."],
  ["CORRECTION_WINDOW_CLOSED", "Inventeringar som är äldre än 30 dagar kan bara visas."],
  ["OPENING_COST_CONFLICT", "Drycken har redan ett inköpspris i en annan inventering."],
]);

async function stockCountRequest<T>(path: string, init?: RequestInit) {
  try {
    return await apiRequest<T>(stockCountPaths.base + path, fallback, init);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(fallback, { cause: error });
    if (!(error instanceof ApiError)) throw error;
    throw new ApiError(messages.get(error.code ?? "") ?? (error.status === 401 || error.status === 403 ? error.message : fallback), error.status, error.code);
  }
}

export const stockCountsQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["stock-counts"],
  queryFn: ({ signal }) => stockCountRequest<StockCountListItem[]>("", { signal }),
});

export function stockCountQuery(id: string) {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, id],
    queryFn: ({ signal }) => stockCountRequest<StockCountDetail>(
      stockCountPaths.detail.replace(":id", encodeURIComponent(id)), { signal },
    ),
  });
}

export function zeroCheckQuery(countedAt: string) {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, "zero-check", countedAt],
    queryFn: ({ signal }) => stockCountRequest<ZeroCheckDrink[]>(
      stockCountPaths.zeroCheck + "?" + new URLSearchParams({ countedAt }), { signal },
    ),
    staleTime: 0,
    retry: false,
  });
}

export function saveStockCount(body: SaveStockCountBody) {
  return stockCountRequest<SavedStockCount>("", jsonRequest("POST", body));
}

export function correctStockCount({ id, productId, body }: { id: string; productId: string; body: CorrectStockCountBody }) {
  const path = stockCountPaths.correction.replace(":id", encodeURIComponent(id)).replace(":productId", encodeURIComponent(productId));
  return stockCountRequest<StockCountCorrectionResult>(path, jsonRequest("POST", body));
}
