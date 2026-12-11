import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/liquor")({
  beforeLoad: () => { throw redirect({ to: "/admin/stock", search: { view: "liquor" }, replace: true }); },
});
