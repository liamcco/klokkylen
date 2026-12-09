import { createFileRoute } from "@tanstack/react-router";
import { liquorProductsQuery } from "~/liquor/api";
import { LiquorPage } from "~/liquor/liquor-page";

export const Route = createFileRoute("/admin/liquor")({
  loader: async ({ context: { queryClient, session } }) => {
    if (session?.admin) await queryClient.ensureQueryData({ ...liquorProductsQuery, revalidateIfStale: true });
  },
  component: LiquorPage,
});
