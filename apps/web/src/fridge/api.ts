import { queryOptions } from "@tanstack/react-query";
import type { FridgeDrink } from "@klokkylen/contracts/catalogue";
import { apiRequest } from "~/shared/api";

export function fridgeRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/products/fridge" + path, "Det gick inte att nå kylen. Försök igen.", init);
}

export const fridgeQuery = queryOptions({
  queryKey: ["fridge"],
  queryFn: ({ signal }) => fridgeRequest<FridgeDrink[]>("", { signal }),
  staleTime: 15_000,
  refetchInterval: 30_000,
});

export async function findFridgeDrink(barcode: string, signal: AbortSignal) {
  if (barcode.length > 128 || /[\r\n\0]/.test(barcode)) return undefined;
  const query = new URLSearchParams({ barcode });
  const [drink] = await fridgeRequest<FridgeDrink[]>(`?${query}`, { signal });
  return drink;
}
