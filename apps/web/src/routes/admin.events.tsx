import { createFileRoute } from "@tanstack/react-router";
import { EventLogPage } from "~/history/event-log-page";
import { readEventLogSearch } from "~/history/event-log-search";

export const Route = createFileRoute("/admin/events")({
  validateSearch: (search: Record<string, unknown>) => readEventLogSearch(search),
  component: EventLogPage,
});
