import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import type { SaveStockPurchaseBody } from "@klokkylen/contracts/stock-purchases";
import { catalogueChangesQuery } from "~/catalogue/api";
import { refreshInventory } from "~/inventory/cache";
import { suppliersQuery } from "~/suppliers/api";
import { saveStockPurchase, stockPurchaseQuery, stockPurchasesQuery } from "./api";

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
        queryClient.invalidateQueries({ queryKey: stockPurchasesQuery.queryKey, exact: true }),
        ...[...updatedPrices].map((productId) =>
          queryClient.invalidateQueries({ queryKey: catalogueChangesQuery(productId).queryKey, exact: true })),
      ]);
    },
  });
}
