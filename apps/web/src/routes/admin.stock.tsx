import { createFileRoute } from "@tanstack/react-router";
import { productsQuery } from "~/catalogue/api";
import { liquorProductsQuery } from "~/liquor/api";
import { preparePageQuery } from "~/shared/page-query";
import { StockPage } from "~/stock/stock-page";

export const Route = createFileRoute("/admin/stock")({
  loader: async ({ cause, context: { queryClient, session } }) => {
    if (!session?.admin || cause === "stay") return;
    await Promise.all([preparePageQuery(queryClient, productsQuery), preparePageQuery(queryClient, liquorProductsQuery)]);
  },
  component: StockPage,
});
