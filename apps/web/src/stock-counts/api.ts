import { queryOptions } from "@tanstack/react-query";
import { stockCountPaths, type SaveStockCountBody, type StockCountErrorCode } from "@klokkylen/contracts/stock-counts";
import { isCountableBottleList, isExpectedBottleList, isExpectedStockList, isStockCount, isStockCountList } from "@klokkylen/contracts/stock-count-wire";
import { ApiError, apiRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { pageQueryRefresh } from "~/shared/page-query";

const fallback = "Det gick inte att nå inventeringarna. Försök igen.";

const messages: ReadonlyMap<string, string> = new Map<StockCountErrorCode, string>([
  ["OPERATION_KEY_CONFLICT", "Sparförsöket matchar en tidigare begäran. Kontrollera inventeringen innan du försöker igen."],
  ["INVALID_INPUT", "Kontrollera inventeringens uppgifter och försök igen."],
  ["NOT_FOUND", "Inventeringen eller drycken finns inte."],
  ["ZERO_CHECK_REQUIRED", "Fler drycker behöver nollinventeras. Kontrollera granskningen igen."],
  ["FUTURE_EFFECTIVE_TIME", "Inventeringstiden kan vara högst fem minuter fram i tiden."],
  ["REASON_REQUIRED", "Ange en anledning när inventeringstiden är mer än 7 dagar bakåt i tiden."],
  ["RECORD_ALREADY_VOID", "Inventeringen är redan makulerad."],
]);

async function stockCountRequest(path: string, init?: RequestInit) {
  try {
    return await apiRequest<unknown>(stockCountPaths.base + path, fallback, init);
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
  queryFn: ({ signal }) => validatedStockCount("", isStockCountList, { signal }),
});

export function stockCountQuery(id: string) {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, id],
    queryFn: ({ signal }) => validatedStockCount(
      stockCountPaths.detail.replace(":id", encodeURIComponent(id)), isStockCount, { signal },
    ),
    staleTime: pageQueryRefresh.staleTime,
  });
}

/** Expected stock of every drink at the count's time, or now. Read only by the Count review, after counting. */
export function expectedStockQuery(at: string | undefined) {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, "expected", at ?? "now"],
    queryFn: ({ signal }) => validatedStockCount(
      stockCountPaths.expected + (at ? "?" + new URLSearchParams({ at }) : ""), isExpectedStockList, { signal },
    ),
    staleTime: 0,
    retry: false,
  });
}

export function saveStockCount(body: SaveStockCountBody) {
  return submitInventoryOperation(stockCountPaths.base, body, (request) => validatedStockCount("", isStockCount, request));
}


export function countableBottlesQuery(at: string | undefined) {
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, "bottles", at ?? "now"],
    queryFn: ({ signal }) => validatedStockCount(
      stockCountPaths.bottles + (at ? "?" + new URLSearchParams({ at }) : ""), isCountableBottleList, { signal },
    ),
    staleTime: 0,
  });
}

export function expectedBottlesQuery(at: string | undefined, view: "count" | "write-off" = "count") {
  const params = new URLSearchParams(at ? { at } : undefined);
  if (view === "write-off") params.set("view", view);
  return queryOptions({
    queryKey: [...stockCountsQuery.queryKey, "expected-bottles", at ?? "now", view],
    queryFn: ({ signal }) => validatedStockCount(
      stockCountPaths.expectedBottles + "?" + params, isExpectedBottleList, { signal },
    ),
    staleTime: 0,
    retry: false,
  });
}
