import { queryOptions } from "@tanstack/react-query";
import type { ShoppingList } from "@klokkylen/contracts/shopping-list";
import { apiRequest } from "~/shared/api";
import { pageQueryRefresh } from "~/shared/page-query";

export const shoppingListQuery = queryOptions({
  ...pageQueryRefresh,
  queryKey: ["shopping-list"],
  queryFn: ({ signal }) => apiRequest<ShoppingList>("/shopping-list", "Det gick inte att läsa in Att köpa. Försök igen.", { signal }),
});
