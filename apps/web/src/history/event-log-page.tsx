import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowUp, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { historyEventLabels, type DatedHistoryEvent, type HistoryEventPage } from "@klokkylen/contracts/history";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { EventDetails, prefetchEventDetails } from "./event-details";
import { EventLogFilters } from "./event-log-filters";
import { historyEventsQuery, type EventLogSearch } from "./api";

const eventRoute = getRouteApi("/admin/events");
const osloDate = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeZone: "Europe/Oslo" });
const osloTime = new Intl.DateTimeFormat("sv-SE", { timeStyle: "medium", timeZone: "Europe/Oslo" });
const numbers = new Intl.NumberFormat("sv-SE");

function eventKey(event: DatedHistoryEvent) {
  return `${event.at}-${event.kind}-${event.id}`;
}

export function EventLogPage() {
  const search = eventRoute.useSearch();
  const navigate = eventRoute.useNavigate();
  const { range, scope, productId, q, kind, by, actions, products, from, through, at, older, newer } = search;
  const [filterReset, setFilterReset] = useState(0);
  const events = useQuery(historyEventsQuery(search));
  const searchKey = JSON.stringify(search);
  const list = useRef<HTMLUListElement>(null);
  const [displayed, setDisplayed] = useState<{ searchKey: string; page: HistoryEventPage }>();
  const latest = events.isPlaceholderData ? undefined : events.data;
  const displayedPage = displayed?.searchKey === searchKey ? displayed.page : undefined;
  const page = latest && displayedPage ? displayedPage : events.data;
  const hasNewEvents = Boolean(latest && displayedPage && latest !== displayedPage);
  const hasCursor = Boolean(older || newer);
  const filtered = Boolean(productId || q || kind || by?.length || actions?.length || products?.length || from || through || at || range !== "all");

  useLayoutEffect(() => {
    if (!latest || latest === displayedPage) return;
    // The app header is sticky. Hold newly arrived rows once the start of the list is behind it.
    if (displayedPage && list.current && list.current.getBoundingClientRect().top < 64) {
      const displayedKeys = new Set(displayedPage.events.map(eventKey));
      if (latest.events.some((event) => !displayedKeys.has(eventKey(event)))) return;
    }
    setDisplayed({ searchKey, page: latest });
  }, [displayedPage, latest, searchKey]);

  function showNewEvents() {
    if (!latest) return;
    flushSync(() => setDisplayed({ searchKey, page: latest }));
    list.current?.focus({ preventScroll: true });
    list.current?.scrollIntoView();
  }

  function changeFilters(patch: Partial<EventLogSearch>) {
    void navigate({ search: (previous) => ({ ...previous, ...patch, older: undefined, newer: undefined }), resetScroll: false });
  }

  return <section aria-labelledby="event-log-title">
    <header className="mb-5">
      <h1 id="event-log-title">{scope === "liquor" ? "Händelselogg för sprit" : "Händelselogg"}</h1>
    </header>
    <EventLogFilters key={filterReset} search={search} onChange={changeFilters} searching={events.isPlaceholderData} />
    {(at || filtered || scope) && <div className="mt-2 flex flex-wrap items-center gap-x-3 text-sm">
      {at && <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
        <p>Vald tidpunkt <time dateTime={at}>{osloDate.format(new Date(at))} kl. {osloTime.format(new Date(at))}</time></p>
        <Button variant="link" onClick={() => changeFilters({ at: undefined })}>Visa hela perioden</Button>
      </div>}
      {scope && <Link to="/admin/events" search={{ ...search, scope: undefined, older: undefined, newer: undefined }}
        resetScroll={false} className={buttonVariants({ variant: "link", className: "px-0" })}>Visa alla lagerhändelser</Link>}
      {filtered && <Button variant="ghost" onClick={() => {
        setFilterReset((count) => count + 1);
        changeFilters({
          range: "all", productId: undefined, q: undefined, kind: undefined, from: undefined, through: undefined, at: undefined,
          by: undefined, actions: undefined, products: undefined,
        });
      }}>Rensa filter</Button>}
    </div>}
    <p role="status" className="sr-only">{hasNewEvents ? "Nya händelser finns att visa." : ""}</p>
    {hasNewEvents && <div className="sticky top-16 z-10 flex h-0 justify-center">
      <Button type="button" className="mt-2 h-11 self-start shadow-md" onClick={showNewEvents}>
        <ArrowUp aria-hidden="true" /> Nya händelser
      </Button>
    </div>}
    <div className="mt-4 overflow-hidden rounded-xl border bg-card" aria-busy={events.isPending || events.isPlaceholderData}>
      {events.isPending && <p role="status" className="p-5 text-sm text-muted-foreground">Läser in händelser…</p>}
      {events.isError && <div className="p-4"><Alert variant="destructive">
        <AlertTitle>{events.error.message}</AlertTitle>
        <Button variant="link" className="w-fit px-0" onClick={() => void events.refetch()}>Försök igen</Button>
      </Alert></div>}
      {!events.isPlaceholderData && page?.events.length === 0 && <div className="p-6 text-sm">
        <p role="status" className="font-medium">{hasCursor ? "Den här sidan är tom." : filtered ? "Inga händelser matchar filtren." : "Inga händelser har registrerats."}</p>
        {hasCursor && <Link to="/admin/events" search={{ ...search, older: undefined, newer: undefined }}
          className={buttonVariants({ variant: "link", className: "px-0" })}>Visa de senaste händelserna</Link>}
      </div>}
      {page && page.events.length > 0 && <div inert={events.isPlaceholderData} className="inert:opacity-55">
        <div aria-hidden="true" className="hidden grid-cols-[9rem_minmax(0,1fr)_minmax(0,12rem)_1rem] gap-4 border-b bg-muted/70 px-5 py-2 text-xs font-medium text-muted-foreground sm:grid">
          <span>Datum och tid</span><span>Händelse</span><span>Registrerad av</span>
        </div>
        <ul ref={list} tabIndex={-1} aria-label="Händelser" className="scroll-mt-20 divide-y">
          {page.events.map((event) => <li key={eventKey(event)}>
            <EventRow event={event} />
          </li>)}
        </ul>
        <EventPagination page={page} search={search} />
      </div>}
    </div>
    {events.isPlaceholderData && <p role="status" className="sr-only">Läser in nya händelser…</p>}
  </section>;
}

function EventRow({ event }: { event: DatedHistoryEvent }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const hoverTimer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const at = new Date(event.at);
  return <details className="group" onToggle={(toggle) => setOpen(toggle.currentTarget.open)}>
    <summary
      className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 wrap-anywhere hover:bg-muted/55 focus-visible:-outline-offset-2 group-open:bg-muted/70 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,12rem)_1rem] sm:gap-x-4 sm:px-5 [&::-webkit-details-marker]:hidden"
      onPointerEnter={(pointer) => {
        if (!open && pointer.pointerType === "mouse") {
          hoverTimer.current = window.setTimeout(() => prefetchEventDetails(queryClient, event), 120);
        }
      }}
      onPointerLeave={() => window.clearTimeout(hoverTimer.current)}
      onFocus={(focus) => {
        if (!open && focus.currentTarget.matches(":focus-visible")) prefetchEventDetails(queryClient, event);
      }}
    >
      <time dateTime={event.at} className="col-span-2 text-xs tabular-nums text-muted-foreground sm:col-span-1 sm:text-sm">
        <span className="font-medium text-foreground">{osloDate.format(at)}</span>{" "}
        {event.kind !== "price" && <span className="sm:block">{osloTime.format(at)}</span>}
      </time>
      <span className="font-medium">
        {historyEventLabels[event.kind]}
        {"productName" in event && event.productName && <span className="block text-sm font-normal text-muted-foreground">{event.productName}</span>}
      </span>
      <span className="col-start-1 row-start-3 text-sm text-muted-foreground empty:hidden sm:col-start-3 sm:row-start-1">
        {event.actorName && <><span className="sm:sr-only">Registrerad av </span>{event.actorName}</>}
      </span>
      <ChevronDown aria-hidden="true" className="col-start-2 row-start-2 size-4 text-primary group-open:rotate-180 sm:col-start-4 sm:row-start-1" />
    </summary>
    {open && <div className="border-t border-l-[3px] border-l-primary/60 bg-background/60 px-4 py-4 text-sm sm:px-5">
      <EventDetails event={event} />
    </div>}
  </details>;
}

function EventPagination({ page, search }: { page: HistoryEventPage; search: EventLogSearch }) {
  const base = { ...search, older: undefined, newer: undefined };
  const pager = buttonVariants({ variant: "outline", className: "h-11 bg-card" });
  const position = page.position ?? 1;

  return <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/45 px-4 py-3 sm:px-5">
    <p role="status" className="text-sm tabular-nums text-muted-foreground">
      {page.total === undefined
        ? `${numbers.format(page.events.length)} händelser`
        : `${numbers.format(position)}–${numbers.format(position + page.events.length - 1)} av ${numbers.format(page.total)} händelser`}
    </p>
    {(page.older || page.newer) && <nav aria-label="Händelsesidor" className="flex flex-wrap gap-2">
      {page.newer && <Link to="/admin/events" search={base} className={pager} aria-label="Första sidan">
        <ChevronsLeft aria-hidden="true" /> Första
      </Link>}
      {page.newer
        ? <Link to="/admin/events" search={{ ...base, newer: page.newer }} className={pager}>
          <ChevronLeft aria-hidden="true" /> Nyare
        </Link>
        : <Button variant="outline" className="h-11" disabled><ChevronLeft aria-hidden="true" /> Nyare</Button>}
      {page.older
        ? <Link to="/admin/events" search={{ ...base, older: page.older }} className={pager}>
          Äldre <ChevronRight aria-hidden="true" />
        </Link>
        : <Button variant="outline" className="h-11" disabled>Äldre <ChevronRight aria-hidden="true" /></Button>}
    </nav>}
  </div>;
}
