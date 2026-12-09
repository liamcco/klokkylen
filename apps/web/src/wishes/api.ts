import { queryOptions } from "@tanstack/react-query";
import type { WishGroup } from "@klokkylen/contracts/wishes";
import { apiRequest } from "~/shared/api";

export function wishRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/wishes" + path, "Det gick inte att nå önskemålen. Försök igen.", init);
}

export const wishesQuery = queryOptions({
  staleTime: 30_000,
  queryKey: ["wishes"],
  queryFn: ({ signal }) => wishRequest<WishGroup[]>("", { signal }),
});
