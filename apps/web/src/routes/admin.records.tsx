import { createFileRoute } from "@tanstack/react-router";
import { productsQuery } from "~/catalogue/api";
import { preparePageQuery } from "~/shared/page-query";


import { readStockRecordsSearch } from "~/records/search";
import { RecordsPage } from "~/records/records-page";
import { recordsQuery } from "~/records/api";
import { filtersOf } from "~/records/search";

export const Route = createFileRoute("/admin/records")({
  validateSearch: readStockRecordsSearch,
  loaderDeps: ({ search }) => ({ record: search.record, liquorBarcode: search.liquorBarcode, draft: search.draft, filters: filtersOf(search) }),
  loader: async ({ cause, context: { queryClient, session }, deps: { liquorBarcode, draft, filters } }) => {
    if (!session?.admin || cause === "stay") return;
    await Promise.all([
      preparePageQuery(queryClient, recordsQuery(filters)),
      liquorBarcode || draft ? preparePageQuery(queryClient, productsQuery) : undefined,
    ]);
  },
  component: RecordsPage,
});
