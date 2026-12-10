import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import type { SaveStockCountBody } from "@klokkylen/contracts/stock-counts";
import { refreshInventory } from "~/inventory/cache";
import { voidRecord } from "~/records/api";
import { stockPurchasesQuery } from "~/stock-purchases/api";
import { saveStockCount, stockCountQuery } from "./api";

/** A backdated count or a void re-posts later movements, so every count and Inköp may show new balances. */
function refreshRecords(queryClient: QueryClient) {
  return Promise.all([refreshInventory(queryClient), queryClient.invalidateQueries({ queryKey: stockPurchasesQuery.queryKey })]);
}

export function saveStockCountOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: (body: SaveStockCountBody) => saveStockCount(body),
    onSuccess: async (saved) => {
      queryClient.setQueryData(stockCountQuery(saved.id).queryKey, saved);
      await refreshRecords(queryClient);
    },
  });
}

export function voidStockCountOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => voidRecord(id, { reason }),
    onSuccess: () => refreshRecords(queryClient),
  });
}
