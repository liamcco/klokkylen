import { createFileRoute } from "@tanstack/react-router";
import { fridgeQuery } from "~/catalogue/api";
import { FridgePage } from "~/fridge/fridge-page";
import { liquorProductsQuery } from "~/liquor/api";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } => ({
    returnTo: typeof search.returnTo === "string" ? search.returnTo : undefined,
  }),
  loader: async ({ context: { queryClient, session } }) => {
    if (session?.admin) void queryClient.prefetchQuery(liquorProductsQuery);
    if (session) await queryClient.ensureQueryData(fridgeQuery);
  },
  component: FridgePage,
});
