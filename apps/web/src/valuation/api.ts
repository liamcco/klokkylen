import { queryOptions } from "@tanstack/react-query";
import type { InventoryValuation } from "@klokkylen/contracts/valuation";
import { apiRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export const valuationQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["valuation"],
  queryFn: ({ signal }) => apiRequest<InventoryValuation>("/valuation", "Det gick inte att läsa in lagervärdet.", { signal }),
});
