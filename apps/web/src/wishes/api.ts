import { queryOptions } from "@tanstack/react-query";
import type { WishGroup } from "@klokkylen/contracts/wishes";
import { apiRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export function wishRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/wishes" + path, "Det gick inte att nå önskemålen. Försök igen.", init);
}

export const wishesQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["wishes"],
  queryFn: ({ signal }) => wishRequest<WishGroup[]>("", { signal }),
});
