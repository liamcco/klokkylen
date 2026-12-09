import { createFileRoute, redirect } from "@tanstack/react-router";
import { readInventorySearch } from "~/inventory/search";

export const Route = createFileRoute("/admin/history")({
  validateSearch: readInventorySearch,
  beforeLoad: ({ search }) => { throw redirect({ to: "/admin/inventory", search, replace: true }); },
});
