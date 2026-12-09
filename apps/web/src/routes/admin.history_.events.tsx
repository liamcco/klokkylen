import { createFileRoute, redirect } from "@tanstack/react-router";
import { readEventLogSearch } from "~/history/event-log-search";

export const Route = createFileRoute("/admin/history_/events")({
  validateSearch: (search: Record<string, unknown>) => readEventLogSearch(search, "30"),
  beforeLoad: ({ search }) => { throw redirect({ to: "/admin/events", search, replace: true }); },
});
