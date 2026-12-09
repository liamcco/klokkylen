import { createFileRoute, redirect } from "@tanstack/react-router";
import { readInventorySearch } from "~/inventory/search";

export const Route = createFileRoute("/admin/valuation")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/inventory", search: readInventorySearch({}), replace: true });
  },
});
