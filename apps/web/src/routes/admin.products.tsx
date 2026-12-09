import { createFileRoute } from "@tanstack/react-router";
import { productsQuery, productSearchQuery } from "~/catalogue/api";
import { CataloguePage } from "~/catalogue/catalogue-page";

export const Route = createFileRoute("/admin/products")({
  validateSearch: (search: Record<string, unknown>): { create?: true; q?: string } => ({
    create: search.create === true ? true : undefined,
    q: typeof search.q === "string" ? search.q.slice(0, 160) || undefined : undefined,
  }),
  loaderDeps: ({ search }) => ({ term: search.q?.trim() }),
  loader: async ({ cause, context: { queryClient, session }, deps: { term } }) => {
    if (!session?.admin || cause === "stay") return;
    if (term) {
      void queryClient.prefetchQuery(productsQuery);
      await queryClient.prefetchQuery(productSearchQuery(term));
      return;
    }
    await queryClient.ensureQueryData({ ...productsQuery, revalidateIfStale: true });
  },
  component: CataloguePage,
});
