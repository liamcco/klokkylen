import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext } from "@tanstack/react-router";
import { AppLayout } from "~/app-layout";
import { sessionQuery } from "~/auth/api";
import { RouteMissing } from "~/route-status";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: async ({ context: { queryClient } }) => ({
    session: await queryClient.ensureQueryData(sessionQuery),
  }),
  component: AppLayout,
  notFoundComponent: RouteMissing,
});
