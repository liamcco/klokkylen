import { createFileRoute } from "@tanstack/react-router";
import { pendingReportsQuery } from "~/reports/api";
import { ReportsPage } from "~/reports/reports-page";

export const Route = createFileRoute("/admin/reports")({
  loader: async ({ context: { queryClient, session } }) => {
    if (session?.admin) await queryClient.ensureQueryData({ ...pendingReportsQuery, revalidateIfStale: true });
  },
  component: ReportsPage,
});
