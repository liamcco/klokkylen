import { createFileRoute } from "@tanstack/react-router";
import { productsQuery } from "~/catalogue/api";
import { preparePageQuery } from "~/shared/page-query";
import { writeOffQuery, writeOffsQuery } from "~/write-offs/api";
import { readWriteOffsSearch } from "~/write-offs/search";
import { WriteOffsPage } from "~/write-offs/write-offs-page";

export const Route = createFileRoute("/admin/write-offs")({
  validateSearch: readWriteOffsSearch,
  loaderDeps: ({ search }) => ({ kind: search.kind, record: search.record, draft: search.draft }),
  loader: async ({ cause, context: { queryClient, session }, deps: { kind, record, draft } }) => {
    if (!session?.admin || cause === "stay") return;
    await Promise.all([
      preparePageQuery(queryClient, writeOffsQuery(kind)),
      record ? preparePageQuery(queryClient, writeOffQuery(kind, record)) : undefined,
      record || draft ? preparePageQuery(queryClient, productsQuery) : undefined,
    ]);
  },
  component: WriteOffsPage,
});
