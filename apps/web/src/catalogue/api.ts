import { queryOptions } from "@tanstack/react-query";
import type { BarcodeSuggestion, CatalogueChange, FridgeDrink, PriceEntry, ProductList } from "@klokkylen/contracts/catalogue";
import { apiRequest } from "~/shared/api";

export { jsonRequest } from "~/shared/api";

export function catalogueRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/products" + path, "Det gick inte att nå produktkatalogen. Försök igen.", init);
}

export const productsQuery = queryOptions({
  queryKey: ["products"],
  queryFn: ({ signal }) => catalogueRequest<ProductList>("", { signal }),
  staleTime: 60_000,
  refetchOnWindowFocus: "always",
});

export function productSearchQuery(term: string) {
  return queryOptions({
    queryKey: [...productsQuery.queryKey, { term }],
    queryFn: ({ signal }) => catalogueRequest<ProductList>("?q=" + encodeURIComponent(term), { signal }),
    staleTime: 60_000,
    enabled: Boolean(term),
  });
}

export const fridgeQuery = queryOptions({
  queryKey: ["fridge"],
  queryFn: ({ signal }) => catalogueRequest<FridgeDrink[]>("/fridge", { signal }),
  staleTime: 15_000,
  refetchInterval: 30_000,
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
  staleTime: 60_000,
});

export function sellingPricesQuery(productId: string) {
  return queryOptions({
    queryKey: ["selling-prices", productId],
    queryFn: ({ signal }) => catalogueRequest<PriceEntry[]>(`/${productId}/prices`, { signal }),
  });
}

export function catalogueChangesQuery(productId: string) {
  return queryOptions({
    queryKey: ["catalogue-changes", productId],
    queryFn: ({ signal }) => catalogueRequest<CatalogueChange[]>(`/${productId}/changes`, { signal }),
  });
}

export function barcodeLookupQuery(barcode: string) {
  return queryOptions({
    queryKey: ["barcode-lookup", barcode],
    queryFn: ({ signal }) => catalogueRequest<{ product: BarcodeSuggestion | null }>(`/barcode-lookup/${barcode}`, { signal }),
    retry: false,
    staleTime: Infinity,
  });
}
