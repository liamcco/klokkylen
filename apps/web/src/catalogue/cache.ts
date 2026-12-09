import type { QueryClient } from "@tanstack/react-query";
import { historyQueryKey } from "~/history/api";
import { liquorProductsQuery } from "~/liquor/api";
import { valuationQuery } from "~/valuation/api";
import { fridgeQuery } from "~/fridge/api";
import { catalogueChangesQuery, productsQuery, productTagsQuery, sellingPricesQuery } from "./api";

export async function refreshCatalogue(queryClient: QueryClient, id?: string) {
  const keys = [productsQuery.queryKey, productTagsQuery.queryKey, fridgeQuery.queryKey, liquorProductsQuery.queryKey];
  const projections = id
    ? [historyQueryKey, valuationQuery.queryKey, sellingPricesQuery(id).queryKey, catalogueChangesQuery(id).queryKey]
    : [];
  await Promise.all([...keys, ...projections].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
