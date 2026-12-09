import { createFileRoute } from "@tanstack/react-router";
import { readHistoryRange } from "@klokkylen/contracts/history";
import { historyEventsQuery, type EventLogSearch } from "~/history/api";
import { EventLogPage } from "~/history/event-log-page";

export const Route = createFileRoute("/admin/history_/events")({
  validateSearch: (search: Record<string, unknown>): EventLogSearch => ({
    range: readHistoryRange(String(search.range)) ?? "30",
    at: typeof search.at === "string" && Number.isFinite(Date.parse(search.at)) ? search.at : undefined,
    scope: search.scope === "liquor" ? "liquor" : undefined,
    older: typeof search.older === "string" ? search.older : undefined,
    newer: typeof search.newer === "string" ? search.newer : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ cause, context: { queryClient, session }, deps }) => {
    if (session?.admin && cause !== "stay") await queryClient.ensureQueryData(historyEventsQuery(deps));
  },
  component: EventLogPage,
});
