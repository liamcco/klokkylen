import { queryOptions } from "@tanstack/react-query";
import type { WishGroup } from "../../../../shared/wishes";
import { apiRequest } from "~/shared/api";

export function wishRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/wishes" + path, "Det gick inte att nå önskelistan. Försök igen.", init);
}

export const wishesQuery = queryOptions({
  queryKey: ["wishes"],
  queryFn: ({ signal }) => wishRequest<WishGroup[]>("", { signal }),
});
