import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/admin")({
  beforeLoad: ({ context: { session }, location }) => {
    if (!session) throw redirect({ to: "/", search: { returnTo: location.href }, replace: true });
    if (!session.admin && !session.renewalRequired) throw redirect({ to: "/", replace: true });
  },
  component: Outlet,
});
