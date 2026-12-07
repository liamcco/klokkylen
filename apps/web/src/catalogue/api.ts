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

export async function findFridgeDrink(barcode: string, signal: AbortSignal) {
  if (barcode.length > 128 || /[\r\n\0]/.test(barcode)) return undefined;
  const query = new URLSearchParams({ barcode });
  const [drink] = await catalogueRequest<FridgeDrink[]>(`/fridge?${query}`, { signal });
  return drink;
}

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
