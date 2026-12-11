import type { QueryClient } from "@tanstack/react-query";
import { productsQuery } from "~/catalogue/api";
import { fridgeQuery } from "~/fridge/api";
import { historyQueryKey } from "~/history/api";
import { liquorProductsQuery } from "~/liquor/api";
import { pendingReportsQuery } from "~/reports/api";
import { stockCountsQuery } from "~/stock-counts/api";
import { shoppingListQuery } from "~/shopping-list/api";
import { valuationQuery } from "~/valuation/api";

export async function refreshInventory(queryClient: QueryClient) {
  await Promise.all([
    ["records"],
    ["record"],
    stockCountsQuery.queryKey,
    pendingReportsQuery.queryKey,
    productsQuery.queryKey,
    fridgeQuery.queryKey,
    liquorProductsQuery.queryKey,
    historyQueryKey,
    valuationQuery.queryKey,
    shoppingListQuery.queryKey,
  ].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
