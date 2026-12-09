import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import { historyRangeLabels, type DatedHistoryEvent, type HistoryEvent } from "@klokkylen/contracts/history";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { EventDetails } from "./event-details";
import { historyEventsQuery } from "./api";

const eventRoute = getRouteApi("/admin/history_/events");
const eventLabel: Record<HistoryEvent["kind"], string> = {
  "stock-purchase": "Inköp",
  "stock-count": "Inventering",
  price: "Prisändring",
  "bottle-arrival": "Flaska registrerad i lager",
  "bottle-open": "Flaska öppnad",
  "bottle-empty": "Flaska tömd",
  "bottle-open-reversed": "Öppning ångrad",
  "bottle-empty-restored": "Tömning ångrad",
};
const dateTime = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Oslo",
});

export function EventLogPage() {
  const search = eventRoute.useSearch();
  const { range, at, older, newer, scope } = search;
  const events = useQuery(historyEventsQuery(search));
  const page = events.data;
  const rangeLink = buttonVariants({ variant: "link", className: "px-0" });
  const pager = buttonVariants({ variant: "outline", size: "sm" });

  return <>
    <header className="mb-5">
      <h1>{scope === "liquor" ? "Händelselogg för sprit" : "Händelselogg"}</h1>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground">
        <p>{at ? <time dateTime={at}>{dateTime.format(new Date(at))}</time> : historyRangeLabels[range]} <span>(Oslo-tid)</span></p>
        {at && <Link to="/admin/history/events" search={{ range, scope }} className={rangeLink}>Visa hela perioden</Link>}
      </div>
    </header>
    {events.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in händelser…</p>}
    {events.isError && <Alert variant="destructive">
      <AlertTitle>{events.error.message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={() => void events.refetch()}>Försök igen</Button>
    </Alert>}
    {events.isPlaceholderData && <p role="status" className="text-sm text-muted-foreground">Läser in nya händelser…</p>}
    {!events.isPlaceholderData && page?.events.length === 0 && <p className="text-sm text-muted-foreground">
      {older || newer ? "Den här sidan har inga händelser." : at ? "Inga händelser vid den här tidpunkten." : "Inga händelser under den här perioden."}
    </p>}
    {page && page.events.length > 0 && <ol inert={events.isPlaceholderData} className="divide-y rounded-xl border bg-card inert:opacity-60">
      {page.events.map((event) => <li key={`${event.at}-${event.kind}-${event.id}`} className="px-3 sm:px-4">
        <EventRow event={event} />
      </li>)}
    </ol>}
    {!events.isPlaceholderData && page && (page.newer || page.older || older || newer) && <nav aria-label="Händelsesidor" className="mt-4 flex flex-wrap gap-2">
      {page.newer && <Link to="/admin/history/events" search={{ range, scope, at, newer: page.newer }} className={pager}>Nyare händelser</Link>}
      {page.older && <Link to="/admin/history/events" search={{ range, scope, at, older: page.older }} className={pager}>Äldre händelser</Link>}
      {page.events.length === 0 && <Link to="/admin/history/events" search={{ range, scope, at }} className={pager}>Tillbaka till de senaste händelserna</Link>}
    </nav>}
  </>;
}

function EventRow({ event }: { event: DatedHistoryEvent }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={(toggle) => setOpen(toggle.currentTarget.open)}>
    <summary className="cursor-pointer break-words py-3 font-medium">
      <span className="inline-flex flex-wrap items-baseline gap-x-3 align-top">
        <span>{eventLabel[event.kind]}
          {"productName" in event && event.productName && <span className="ml-2 font-normal text-muted-foreground">{event.productName}</span>}
        </span>
        {event.actorName && <span className="text-sm font-normal text-muted-foreground">av {event.actorName}</span>}
        <time dateTime={event.at} className="text-sm font-normal tabular-nums text-muted-foreground">{dateTime.format(new Date(event.at))}</time>
      </span>
    </summary>
    {open && <div className="pb-3 pl-4 text-sm"><EventDetails event={event} /></div>}
  </details>;
}
