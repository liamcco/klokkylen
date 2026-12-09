import { createFileRoute } from "@tanstack/react-router";
import { productsQuery } from "~/catalogue/api";
import { stockCountQuery, stockCountsQuery } from "~/stock-counts/api";
import { stockPurchaseQuery, stockPurchasesQuery } from "~/stock-purchases/api";
import { readStockRecordsSearch } from "~/stock-records/search";
import { StockRecordsPage } from "~/stock-records/stock-records-page";

export const Route = createFileRoute("/admin/stock-records")({
  validateSearch: readStockRecordsSearch,
  loaderDeps: ({ search }) => ({ record: search.record, liquorBarcode: search.liquorBarcode }),
  loader: async ({ cause, context: { queryClient, session }, deps: { record, liquorBarcode } }) => {
    if (!session?.admin || cause === "stay") return;
    const catalogue = queryClient.prefetchQuery(productsQuery);
    const counts = queryClient.prefetchQuery(stockCountsQuery);
    const purchases = queryClient.prefetchQuery(stockPurchasesQuery);
    if (record?.kind === "count") {
      await queryClient.prefetchQuery(stockCountQuery(record.id));
    } else if (record?.kind === "stock-purchase") {
      await Promise.all([catalogue, queryClient.prefetchQuery(stockPurchaseQuery(record.id))]);
    } else {
      await Promise.all([counts, purchases, ...(liquorBarcode ? [catalogue] : [])]);
    }
  },
  component: StockRecordsPage,
});
