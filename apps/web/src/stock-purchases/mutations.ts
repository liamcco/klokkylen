import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { catalogueChangesQuery } from "~/catalogue/api";
import { liquorProductsQuery } from "~/liquor/api";
import { refreshInventory } from "~/inventory/cache";
import { jsonRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import type { receiptLine } from "./receipt-draft";
import { stockPurchaseQuery, stockPurchaseRequest, stockPurchasesQuery } from "./api";

type StockPurchaseBody = {
  arrivedAt: string;
  lines: ReturnType<typeof receiptLine>["submitted"][];
  receiptTotalMinor: number | null;
  pantMinor?: number | null;
  returnedPantMinor?: number;
  receiptNote: string;
  revision?: number;
  reason: string;
};

export function saveStockPurchaseOptions(queryClient: QueryClient, id?: string) {
  return mutationOptions({
    mutationFn: (body: StockPurchaseBody) => id
      ? stockPurchaseRequest<{ id: string }>(`/${id}/corrections`, jsonRequest("POST", body))
      : submitInventoryOperation("/stock-purchases", body, (request) => stockPurchaseRequest<{ id: string }>("", request)),
    onSuccess: async ({ id }, { lines }) => {
      const updatedPrices = new Set(lines.filter(({ purchasePriceMinor }) => purchasePriceMinor !== undefined)
        .map(({ productId }) => productId));
      await Promise.all([
        refreshInventory(queryClient),
        queryClient.invalidateQueries({ queryKey: liquorProductsQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: stockPurchasesQuery.queryKey, exact: true }),
        queryClient.invalidateQueries({ queryKey: stockPurchaseQuery(id).queryKey, exact: true }),
        ...[...updatedPrices].map((productId) =>
          queryClient.invalidateQueries({ queryKey: catalogueChangesQuery(productId).queryKey, exact: true })),
      ]);
    },
  });
}
