import { queryOptions } from "@tanstack/react-query";
import {
  liquorPaths, type BottleActionBody, type BottleActionKind, type LiquorErrorCode,
} from "@klokkylen/contracts/liquor";
import { isBottleActionResult, isLiquorProductDetail, isLiquorProductList } from "@klokkylen/contracts/liquor-wire";
import { ApiError, apiRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";

const fallback = "Det gick inte att nå spritlagret. Försök igen.";

const messages: ReadonlyMap<string, string> = new Map<LiquorErrorCode, string>([
  ["OPERATION_KEY_CONFLICT", "Försöket matchar en tidigare begäran. Läs in Sprit igen innan du försöker på nytt."],
  ["INVALID_INPUT", "Kontrollera tiden och försök igen."],
  ["NOT_FOUND", "Flaskan eller spritprodukten finns inte."],
  ["BOTTLE_ALREADY_OPENED", "Flaskan är redan öppnad."],
  ["BOTTLE_EMPTY", "Flaskan är tom vid den tiden."],
  ["FUTURE_EFFECTIVE_TIME", "Tiden kan vara högst fem minuter fram i tiden."],
  ["REASON_REQUIRED", "Ange en anledning när tiden är mer än 7 dagar bakåt."],
]);

async function validatedLiquor<T>(path: string, check: (value: unknown) => value is T, init?: RequestInit): Promise<T> {
  const invalidResponse = () => new ApiError("Det gick inte att läsa spritlagret. Försök igen.", 502, "INVALID_RESPONSE");
  let data: unknown;
  try {
    data = await apiRequest(liquorPaths.base + path, fallback, init);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(fallback, { cause: error });
    if (error instanceof SyntaxError) throw invalidResponse();
    if (!(error instanceof ApiError)) throw error;
    const message = messages.get(error.code ?? "") ?? (error.status === 401 || error.status === 403 ? error.message : fallback);
    throw new ApiError(message, error.status, error.code);
  }
  if (!check(data)) throw invalidResponse();
  return data;
}

export const liquorProductsQuery = queryOptions({
  staleTime: 30_000,
  queryKey: ["liquor"],
  queryFn: ({ signal }) => validatedLiquor("", isLiquorProductList, { signal }),
});

export function liquorBottlesQuery(productId: string) {
  return queryOptions({
    queryKey: [...liquorProductsQuery.queryKey, productId],
    queryFn: ({ signal }) => validatedLiquor(
      liquorPaths.detail.replace(":productId", encodeURIComponent(productId)), isLiquorProductDetail, { signal },
    ),
    staleTime: 30_000,
  });
}

/** Saves Öppna or Töm for a bottle, keeping the operation key until the result is known. */
export function saveBottleAction(bottleId: string, kind: BottleActionKind, body: BottleActionBody) {
  const path = (kind === "bottle-opening" ? liquorPaths.opening : liquorPaths.emptying).replace(":id", encodeURIComponent(bottleId));
  return submitInventoryOperation(liquorPaths.base + path, body,
    (request) => validatedLiquor(path, isBottleActionResult, request));
}
