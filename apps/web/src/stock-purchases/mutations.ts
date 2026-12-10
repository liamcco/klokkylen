import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import type { SaveStockPurchaseBody } from "@klokkylen/contracts/stock-purchases";
import { catalogueChangesQuery } from "~/catalogue/api";
import { refreshInventory } from "~/inventory/cache";
import { voidRecord } from "~/records/api";
import { suppliersQuery } from "~/suppliers/api";
import { saveStockPurchase, stockPurchaseQuery, stockPurchasesQuery } from "./api";

/** A backdated save or a void re-posts later movements, so every Inköp list and detail may have changed. */
function refreshStockPurchases(queryClient: QueryClient, except?: string) {
  return queryClient.invalidateQueries({
    queryKey: stockPurchasesQuery.queryKey,
    predicate: ({ queryKey }) => except === undefined || queryKey[1] !== except,
  });
}

export function saveStockPurchaseOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: (body: SaveStockPurchaseBody) => saveStockPurchase(body),
    onSuccess: async (saved, { lines }) => {
      queryClient.setQueryData(stockPurchaseQuery(saved.id).queryKey, saved);
      const updatedPrices = new Set(lines.filter(({ purchasePriceMinor }) => purchasePriceMinor !== undefined)
        .map(({ productId }) => productId));
      await Promise.all([
        refreshInventory(queryClient),
        queryClient.invalidateQueries({ queryKey: suppliersQuery.queryKey, exact: true }),
        refreshStockPurchases(queryClient, saved.id),
        ...[...updatedPrices].map((productId) =>
          queryClient.invalidateQueries({ queryKey: catalogueChangesQuery(productId).queryKey, exact: true })),
      ]);
    },
  });
}

export function voidStockPurchaseOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => voidRecord(id, { reason }),
    onSuccess: async () => {
      await Promise.all([refreshInventory(queryClient), refreshStockPurchases(queryClient)]);
    },
  });
}
