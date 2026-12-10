import { createFileRoute } from "@tanstack/react-router";
import { preparePageQuery } from "~/shared/page-query";
import { shoppingListQuery } from "~/shopping-list/api";
import { ShoppingListPage } from "~/shopping-list/shopping-list-page";

export const Route = createFileRoute("/admin/shopping-list")({
  loader: async ({ context: { queryClient, session } }) => {
    if (session?.admin) await preparePageQuery(queryClient, shoppingListQuery);
  },
  component: ShoppingListPage,
});
