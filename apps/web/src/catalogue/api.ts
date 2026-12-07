import { queryOptions } from "@tanstack/react-query";
import type { FridgeDrink, PriceEntry, ProductList } from "../../../../shared/catalogue";
import { apiRequest } from "~/shared/api";

export { jsonRequest } from "~/shared/api";

export function catalogueRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/products" + path, "Det gick inte att nå produktkatalogen. Försök igen.", init);
}

export const productsQuery = queryOptions({
  queryKey: ["products"],
  queryFn: ({ signal }) => catalogueRequest<ProductList>("", { signal }),
  refetchOnWindowFocus: "always",
});

export const fridgeQuery = queryOptions({
  queryKey: ["fridge"],
  queryFn: ({ signal }) => catalogueRequest<FridgeDrink[]>("/fridge", { signal }),
});

export const productTagsQuery = queryOptions({
  queryKey: ["product-tags"],
  queryFn: ({ signal }) => catalogueRequest<string[]>("/tags", { signal }),
});

export function sellingPricesQuery(productId: string) {
  return queryOptions({
    queryKey: ["selling-prices", productId],
    queryFn: ({ signal }) => catalogueRequest<PriceEntry[]>(`/${productId}/prices`, { signal }),
  });
}
