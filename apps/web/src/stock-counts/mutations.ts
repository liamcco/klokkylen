import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { refreshInventory } from "~/inventory/cache";
import { ApiError } from "~/shared/api";
import { correctStockCount, saveStockCount, stockCountQuery } from "./api";

export function saveStockCountOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: saveStockCount,
    onSuccess: () => refreshInventory(queryClient),
  });
}

export function correctStockCountOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: correctStockCount,
    onSuccess: () => refreshInventory(queryClient),
    onError: (error, { id }) => {
      if (error instanceof ApiError && error.code === "STALE_REVISION") {
        return queryClient.invalidateQueries({ queryKey: stockCountQuery(id).queryKey });
      }
    },
  });
}
