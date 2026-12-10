import { queryOptions } from "@tanstack/react-query";
import {
  stockCountPaths,
  stockCountDraftPaths as draftPaths,
  type StockCountDraft,
  type StockCountDraftEdit,
  type StockCountDraftReview,
  type CorrectStockCountBody,
  type SaveStockCountBody,
  type StockCountCorrectionResult,
  type StockCountErrorCode,
  type StockCountListItem,
  type ZeroCheckDrink,
} from "@klokkylen/contracts/stock-counts";
import { isSavedStockCount, isStockCountDetail } from "@klokkylen/contracts/stock-count-wire";
import { ApiError, apiRequest, jsonRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { pageQueryRefresh } from "~/shared/page-query";

const fallback = "Det gick inte att nå inventeringarna. Försök igen.";

const messages: ReadonlyMap<string, string> = new Map<StockCountErrorCode, string>([
  ["OPERATION_KEY_CONFLICT", "Sparförsöket matchar en tidigare begäran. Kontrollera inventeringen innan du försöker igen."],
  ["INVALID_INPUT", "Kontrollera inventeringens uppgifter och försök igen."],
  ["NOT_FOUND", "Inventeringen eller drycken finns inte."],
  ["DRAFT_CHANGED", "Inventeringen har ändrats. Kontrollera de senaste uppgifterna."],
  ["DRAFT_CLOSED", "Utkastet är avslutat."],
  ["DRAFT_EXPIRED", "Utkastet har gått ut."],
  ["DRAFT_REVIEW_REQUIRED", "Kontrollera nollinventeringen och nya inköp igen."],
  ["DRAFT_UNDO_UNAVAILABLE", "Det går inte längre att ångra slutförandet."],
  ["DRAFT_UNDO_AVAILABLE", "Ångra slutförandet för att ändra inventeringen."],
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

async function validatedStockCount<T>(path: string, check: (value: unknown) => value is T, init?: RequestInit): Promise<T> {
  const invalidResponse = () => new ApiError("Det gick inte att läsa inventeringens uppgifter. Försök igen.", 502, "INVALID_RESPONSE");
  let data: unknown;
  try {
    data = await stockCountRequest(path, init);
  } catch (error) {
    if (error instanceof SyntaxError) throw invalidResponse();
    throw error;
  }
  if (!check(data)) throw invalidResponse();
  return data;
}

export const stockCountsQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["stock-counts"],
  queryFn: ({ signal }) => stockCountRequest<StockCountListItem[]>("", { signal }),
});

export function stockCountQuery(id: string) {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, id],
    queryFn: ({ signal }) => validatedStockCount(
      stockCountPaths.detail.replace(":id", encodeURIComponent(id)), isStockCountDetail, { signal },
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
  return submitInventoryOperation(stockCountPaths.base, body, (request) => validatedStockCount("", isSavedStockCount, request));
}

export function correctStockCount({ id, productId, body }: { id: string; productId: string; body: CorrectStockCountBody }) {
  const path = stockCountPaths.correction.replace(":id", encodeURIComponent(id)).replace(":productId", encodeURIComponent(productId));
  return stockCountRequest<StockCountCorrectionResult>(path, jsonRequest("POST", body));
}

const draftPolling = { refetchInterval: 10_000, retry: false } as const;

export const stockCountDraftQuery = queryOptions({
  ...draftPolling,
  queryKey: ["stock-count-draft"],
  queryFn: ({ signal }) => stockCountRequest<StockCountDraft | null>(draftPaths.base, { signal }),
});

function draftPath(path: string, id: string, productId?: string) {
  return path.replace(":draftId", encodeURIComponent(id)).replace(":productId", encodeURIComponent(productId ?? ""));
}

export function openStockCountDraft(editorId: string, signal?: AbortSignal) {
  return stockCountRequest<StockCountDraft>(draftPaths.base, { ...jsonRequest("POST", { editorId }), signal });
}

export function stockCountEditorQuery(id: string, editorId: string) {
  return queryOptions({
    ...draftPolling,
    queryKey: [...stockCountDraftQuery.queryKey, id, editorId],
    queryFn: ({ signal }) => stockCountRequest<StockCountDraft>(
      draftPath(draftPaths.join, id), { ...jsonRequest("POST", { editorId }), signal },
    ),
  });
}

export function editStockCountDraft(id: string, editorId: string, productId: string, edit: StockCountDraftEdit) {
  return stockCountRequest<StockCountDraft>(
    draftPath(draftPaths.item, id, productId), jsonRequest("POST", { editorId, ...edit }),
  );
}

export function reviewStockCountDraft(id: string, editorId: string, partial: boolean) {
  return stockCountRequest<StockCountDraftReview>(
    draftPath(draftPaths.review, id), jsonRequest("POST", { editorId, partial }),
  );
}

export function finishStockCountDraft(id: string, editorId: string, partial: boolean, review: StockCountDraftReview) {
  const { revision, purchaseToken } = review;
  const path = draftPath(draftPaths.finish, id);
  return submitInventoryOperation(stockCountPaths.base + path, { editorId, partial, revision, purchaseToken },
    (request) => validatedStockCount(path, isSavedStockCount, request));
}

export function undoStockCountDraft(id: string) {
  return stockCountRequest<StockCountDraft>(draftPath(draftPaths.undo, id), { method: "POST" });
}

export function discardStockCountDraft(id: string) {
  return stockCountRequest<null>(draftPath(draftPaths.draft, id), { method: "DELETE" });
}
