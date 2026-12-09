import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/stock-counts")({
  beforeLoad: () => { throw redirect({ to: "/admin/stock-records", replace: true }); },
});
