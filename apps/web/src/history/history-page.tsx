import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { historyRanges, type HistoryEvent, type HistoryRange, type InventoryHistory } from "../../../../shared/history";
import { apiRequest } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { EventDetails } from "./event-details";
import { HistoryChart } from "./history-chart";

const ranges: Record<HistoryRange, string> = { "30": "30 days", "90": "90 days", all: "All time" };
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

export function HistoryPage() {
  const [range, setRange] = useState<HistoryRange>("30");
  const [selectedAt, setSelectedAt] = useState<string | null>(null);
  const history = useQuery({
    queryKey: ["history", range],
    queryFn: ({ signal }) => apiRequest<InventoryHistory>(`/history?range=${range}`, "Could not load inventory history.", { signal }),
  });
  const selected = history.data?.points.find(({ at, events }) => at === selectedAt && events.length > 0);
  const points = selected ? [selected] : history.data?.points.filter(({ events }) => events.length > 0).reverse();
  const nav = buttonVariants({ variant: "link", className: "px-0" });

  return <main className="page-shell max-w-[56rem]">
    <header className="mb-5">
      <nav aria-label="Navigation" className="mb-2 flex flex-wrap gap-x-4">
        <Link to="/" className={nav}><ArrowLeft data-icon="inline-start" /> Klokkylen</Link>
        <Link to="/admin/valuation" className={nav}>Inventory valuation</Link>
      </nav>
      <h1>History</h1>
    </header>
    <div role="group" aria-label="History range" className="mb-4 flex flex-wrap gap-2">
      {historyRanges.map((option) => <Button key={option} size="sm"
        variant={range === option ? "default" : "outline"} aria-pressed={range === option}
        onClick={() => { setSelectedAt(null); setRange(option); }}>
        {ranges[option]}
      </Button>)}
    </div>
    {history.isPending && <p role="status" className="text-sm text-muted-foreground">Loading inventory history…</p>}
    {history.isError && <Alert variant="destructive">
      <AlertTitle>{history.error.message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={() => void history.refetch()}>Retry</Button>
    </Alert>}
    {history.data && <div className="grid gap-3">
      <HistoryChart kind="value" history={history.data} selected={selected} onSelect={(point) => setSelectedAt(point.at)} />
      <HistoryChart kind="stock" history={history.data} selected={selected} onSelect={(point) => setSelectedAt(point.at)} />
      <section className="mt-4" aria-labelledby="history-events">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3">
          <div>
            <h2 id="history-events" className="text-lg font-semibold">Events</h2>
            <p aria-live="polite" className="text-sm text-muted-foreground">
              {selected ? `Showing events at ${dateTime.format(new Date(selected.at))}` : "Times shown in Europe/Oslo"}
            </p>
          </div>
          {selected && <Button size="sm" variant="outline" onClick={() => setSelectedAt(null)}>Show all events</Button>}
        </div>
        {points?.length ? <ol className="divide-y rounded-xl border bg-card">
          {points.map(({ at, events }) => <li key={at} className="px-3 py-2 sm:px-4">
            <time dateTime={at} className="text-sm font-medium text-muted-foreground">{dateTime.format(new Date(at))}</time>
            <ul className="divide-y">
              {events.map((event) => <li key={`${event.kind}-${event.id}`}>
                <EventRow event={event} />
              </li>)}
            </ul>
          </li>)}
        </ol> : <p className="text-sm text-muted-foreground">No inventory events in this range.</p>}
      </section>
    </div>}
  </main>;
}

function EventRow({ event }: { event: HistoryEvent }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={(toggle) => setOpen(toggle.currentTarget.open)}>
    <summary className="cursor-pointer break-words py-2 font-medium">
      {eventLabel[event.kind]}
      {"productName" in event && <> <span className="ml-1 font-normal text-muted-foreground">{event.productName}</span></>}
    </summary>
    {open && <div className="pb-2 pl-3 text-sm"><EventDetails event={event} /></div>}
  </details>;
}
