import { queryOptions } from "@tanstack/react-query";
import type { BarcodeSuggestion, CatalogueChange, PriceEntry, ProductList } from "@klokkylen/contracts/catalogue";
import { isPriceEntryList } from "@klokkylen/contracts/price-wire";
import { ApiError, apiRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export { jsonRequest } from "~/shared/api";

export function catalogueRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/products" + path, "Det gick inte att nå produktkatalogen. Försök igen.", init);
}

export const productsQuery = queryOptions({
  queryKey: ["products"],
  queryFn: ({ signal }) => catalogueRequest<ProductList>("", { signal }),
  staleTime: pageQueryRefresh.staleTime,
  refetchOnWindowFocus: "always",
});

export function productSearchQuery(term: string) {
  return queryOptions({
    queryKey: [...productsQuery.queryKey, { term }],
    queryFn: ({ signal }) => catalogueRequest<ProductList>("?q=" + encodeURIComponent(term), { signal }),
    ...pageQueryRefresh,
    enabled: Boolean(term),
  });
}

export const productTagsQuery = queryOptions({
  queryKey: ["product-tags"],
  queryFn: ({ signal }) => catalogueRequest<string[]>("/tags", { signal }),
  staleTime: 60_000,
});

export function sellingPricesQuery(productId: string) {
  return queryOptions({
    queryKey: ["selling-prices", productId],
    queryFn: async ({ signal }) => {
      const entries = await catalogueRequest<unknown>(`/${productId}/prices`, { signal });
      if (!isPriceEntryList(entries)) {
        throw new ApiError("Det gick inte att läsa försäljningspriserna. Försök igen.", 502, "INVALID_RESPONSE");
      }
      return entries satisfies PriceEntry[];
    },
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
