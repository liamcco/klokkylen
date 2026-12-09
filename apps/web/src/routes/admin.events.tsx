import { createFileRoute } from "@tanstack/react-router";
import { historyEventsQuery } from "~/history/api";
import { EventLogPage } from "~/history/event-log-page";
import { readEventLogSearch } from "~/history/event-log-search";

export const Route = createFileRoute("/admin/events")({
  validateSearch: (search: Record<string, unknown>) => readEventLogSearch(search),
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient, session }, deps, cause }) => {
    if (session?.admin && cause !== "stay") await queryClient.ensureQueryData({ ...historyEventsQuery(deps), revalidateIfStale: true });
  },
  component: EventLogPage,
});
