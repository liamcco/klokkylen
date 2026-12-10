import { createFileRoute } from "@tanstack/react-router";
import { productsQuery } from "~/catalogue/api";
import { preparePageQuery } from "~/shared/page-query";
import { stockCountQuery, stockCountsQuery } from "~/stock-counts/api";
import { stockPurchaseQuery, stockPurchasesQuery } from "~/stock-purchases/api";
import { readStockRecordsSearch } from "~/stock-records/search";
import { StockRecordsPage } from "~/stock-records/stock-records-page";

export const Route = createFileRoute("/admin/stock-records")({
  validateSearch: readStockRecordsSearch,
  loaderDeps: ({ search }) => ({ record: search.record, liquorBarcode: search.liquorBarcode, draft: search.draft }),
  loader: async ({ cause, context: { queryClient, session }, deps: { record, liquorBarcode, draft } }) => {
    if (!session?.admin || cause === "stay") return;
    const counts = preparePageQuery(queryClient, stockCountsQuery);
    const purchases = preparePageQuery(queryClient, stockPurchasesQuery);
    if (record?.kind === "count") {
      await preparePageQuery(queryClient, stockCountQuery(record.id));
    } else if (record?.kind === "stock-purchase") {
      await Promise.all([preparePageQuery(queryClient, productsQuery), preparePageQuery(queryClient, stockPurchaseQuery(record.id))]);
    } else {
      const catalogue = liquorBarcode || draft === "stock-purchase" ? preparePageQuery(queryClient, productsQuery) : undefined;
      await Promise.all([counts, purchases, catalogue]);
    }
  },
  component: StockRecordsPage,
});
