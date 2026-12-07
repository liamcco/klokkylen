import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import type { LiquorProduct } from "../../../../shared/liquor";
import { apiRequest, jsonRequest } from "~/shared/api";

export function liquorRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/liquor" + path, "Could not reach liquor inventory. Try again.", init);
}

export const liquorProductsQuery = queryOptions({
  queryKey: ["liquor"],
  queryFn: ({ signal }) => liquorRequest<LiquorProduct[]>("", { signal }),
});

export function useLiquorSave(path: string, onSave: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: () => object) => liquorRequest<{ id: string }>(path, jsonRequest("POST", body())),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["liquor"] }),
        queryClient.invalidateQueries({ queryKey: ["history"] }),
        queryClient.invalidateQueries({ queryKey: ["valuation"] }),
      ]);
      onSave();
    },
  });
}
