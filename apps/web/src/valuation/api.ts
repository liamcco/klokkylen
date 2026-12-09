import { queryOptions } from "@tanstack/react-query";
import type { InventoryValuation } from "@klokkylen/contracts/valuation";
import { apiRequest } from "~/shared/api";

export const valuationQuery = queryOptions({
  staleTime: 30_000,
  queryKey: ["valuation"],
  queryFn: ({ signal }) => apiRequest<InventoryValuation>("/valuation", "Det gick inte att läsa in lagervärdet.", { signal }),
});
