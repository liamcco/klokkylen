import { createFileRoute } from "@tanstack/react-router";
import { inventoryHistoryQuery } from "~/history/api";
import { InventoryPage } from "~/inventory/inventory-page";
import { readInventorySearch } from "~/inventory/search";
import { preparePageQuery } from "~/shared/page-query";
import { valuationQuery } from "~/valuation/api";

export const Route = createFileRoute("/admin/inventory")({
  validateSearch: readInventorySearch,
  loaderDeps: ({ search }) => ({ range: search.range }),
  loader: async ({ cause, context: { queryClient, session }, deps: { range } }) => {
    if (!session?.admin || cause === "stay") return;
    await Promise.all([
      preparePageQuery(queryClient, inventoryHistoryQuery(range)),
      preparePageQuery(queryClient, valuationQuery),
    ]);
  },
  component: InventoryPage,
});
