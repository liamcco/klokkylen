import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import type { LiquorBottle, LiquorProduct } from "@klokkylen/contracts/liquor";
import { historyQueryKey } from "~/history/api";
import { valuationQuery } from "~/valuation/api";
import { apiRequest, jsonRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";

export function liquorRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/liquor" + path, "Det gick inte att nå spritlagret. Försök igen.", init);
}

export const liquorProductsQuery = queryOptions({
  staleTime: 30_000,
  queryKey: ["liquor"],
  queryFn: ({ signal }) => liquorRequest<LiquorProduct[]>("", { signal }),
});

export function liquorBottleHistoryQuery(productId: string) {
  return queryOptions({
    queryKey: [...liquorProductsQuery.queryKey, productId],
    queryFn: ({ signal }) => liquorRequest<{
      bottles: LiquorBottle[];
      opening: { recordedAt: string; recordedBy: string | null } | null;
    }>(`/${productId}`, { signal }),
    staleTime: 30_000,
  });
}

export function useLiquorSave(path: string, onSave: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (readBody: () => object) => {
      const body = readBody();
      return path.endsWith("/actions")
        ? submitInventoryOperation("/liquor" + path, body, (request) => liquorRequest<{ id: string }>(path, request))
        : liquorRequest<{ id: string }>(path, jsonRequest("POST", body));
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: liquorProductsQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: historyQueryKey }),
        queryClient.invalidateQueries({ queryKey: valuationQuery.queryKey }),
      ]);
      onSave();
    },
  });
}
