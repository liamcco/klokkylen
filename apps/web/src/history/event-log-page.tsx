import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { historyRangeLabels, type HistoryEvent, type HistoryEventPage } from "../../../../shared/history";
import { apiRequest } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { EventDetails } from "./event-details";

const eventRoute = getRouteApi("/admin/history/events");
const eventLabel: Record<HistoryEvent["kind"], string> = {
  shipment: "Shipment",
  "stock-count": "Stock count",
  price: "Price change",
  "bottle-arrival": "Liquor opening stock",
  "bottle-open": "Bottle opened",
  "bottle-empty": "Bottle emptied",
  "bottle-open-reversed": "Bottle opening reversed",
  "bottle-empty-restored": "Bottle emptying reversed",
};
const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Oslo",
});

export function EventLogPage() {
  const { range, at, older, newer } = eventRoute.useSearch();
  const params = new URLSearchParams({ range });
  if (at) params.set("at", at);
  if (older) params.set("older", older);
  if (newer) params.set("newer", newer);
  const events = useQuery({
    queryKey: ["history", "events", params.toString()],
    queryFn: ({ signal }) => apiRequest<HistoryEventPage>(`/history/events?${params}`, "Could not load inventory events.", { signal }),
  });
  const page = events.data;
  const nav = buttonVariants({ variant: "link", className: "px-0" });
  const pager = buttonVariants({ variant: "outline", size: "sm" });

  return <main className="page-shell max-w-[56rem]">
    <header className="mb-5">
      <nav aria-label="Navigation" className="mb-2">
        <Link to="/admin/inventory" search={{ range }} className={nav}><ArrowLeft data-icon="inline-start" /> Inventory</Link>
      </nav>
      <h1>Event log</h1>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground">
        <p>{at ? <time dateTime={at}>{dateTime.format(new Date(at))}</time> : historyRangeLabels[range]} <span>(Oslo time)</span></p>
        {at && <Link to="/admin/history/events" search={{ range }} className={nav}>Show full range</Link>}
      </div>
    </header>
    {events.isPending && <p role="status" className="text-sm text-muted-foreground">Loading events…</p>}
    {events.isError && <Alert variant="destructive">
      <AlertTitle>{events.error.message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={() => void events.refetch()}>Retry</Button>
    </Alert>}
    {page?.events.length === 0 && <p className="text-sm text-muted-foreground">
      {older || newer ? "This page has no events." : at ? "No events at this time." : "No events in this range."}
    </p>}
    {page && page.events.length > 0 && <ol className="divide-y rounded-xl border bg-card">
      {page.events.map((event) => <li key={`${event.at}-${event.kind}-${event.id}`} className="px-3 sm:px-4">
        <EventRow event={event} />
      </li>)}
    </ol>}
    {page && (page.newer || page.older || older || newer) && <nav aria-label="Event pages" className="mt-4 flex flex-wrap gap-2">
      {page.newer && <Link to="/admin/history/events" search={{ range, at, newer: page.newer }} className={pager}>Newer events</Link>}
      {page.older && <Link to="/admin/history/events" search={{ range, at, older: page.older }} className={pager}>Older events</Link>}
      {page.events.length === 0 && <Link to="/admin/history/events" search={{ range, at }} className={pager}>Back to latest events</Link>}
    </nav>}
  </main>;
}

function EventRow({ event }: { event: HistoryEvent & { at: string } }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={(toggle) => setOpen(toggle.currentTarget.open)}>
    <summary className="cursor-pointer break-words py-3 font-medium">
      <span className="inline-flex flex-wrap items-baseline gap-x-3 align-top">
        <span>{eventLabel[event.kind]}
          {"productName" in event && event.productName && <span className="ml-2 font-normal text-muted-foreground">{event.productName}</span>}
        </span>
        <time dateTime={event.at} className="text-sm font-normal tabular-nums text-muted-foreground">{dateTime.format(new Date(event.at))}</time>
      </span>
    </summary>
    {open && <div className="pb-3 pl-4 text-sm"><EventDetails event={event} /></div>}
  </details>;
}
