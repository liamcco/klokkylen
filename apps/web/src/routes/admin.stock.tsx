import { createFileRoute } from "@tanstack/react-router";
import { productsQuery } from "~/catalogue/api";
import { liquorProductsQuery } from "~/liquor/api";
import { preparePageQuery } from "~/shared/page-query";
import { StockPage } from "~/stock/stock-page";
import { readStockSearch } from "~/stock/search";

export const Route = createFileRoute("/admin/stock")({
  validateSearch: readStockSearch,
  loaderDeps: ({ search }) => ({ view: search.view }),
  loader: async ({ cause, context: { queryClient, session }, deps: { view } }) => {
    if (!session?.admin || cause === "stay") return;
    await Promise.all([
      preparePageQuery(queryClient, productsQuery),
      view === "liquor" && preparePageQuery(queryClient, liquorProductsQuery),
    ]);
  },
  component: StockPage,
});
