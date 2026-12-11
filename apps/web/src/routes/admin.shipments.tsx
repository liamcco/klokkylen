import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/shipments")({
  beforeLoad: () => { throw redirect({ to: "/admin/records", replace: true }); },
});
