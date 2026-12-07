import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { historyRangeLabels, historyRanges, type HistoryRange, type InventoryHistory } from "../../../../shared/history";
import { apiRequest } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { HistoryChart } from "./history-chart";

const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Oslo",
});

export function InventoryHistorySection({ range }: { range: HistoryRange }) {
  const [selectedAt, setSelectedAt] = useState<string | null>(null);
  const history = useQuery({
    queryKey: ["history", range],
    queryFn: ({ signal }) => apiRequest<InventoryHistory>(`/history?range=${range}`, "Could not load inventory history.", { signal }),
  });
  const selected = history.data?.points.find(({ at, hasEvent }) => at === selectedAt && hasEvent);
  return <section aria-labelledby="inventory-history">
    <header className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="inventory-history" className="text-xl font-semibold">History</h2>
        <Link to="/admin/history/events" search={{ range }} className={buttonVariants({ variant: "outline" })}>
          Open event log
        </Link>
      </div>
    </header>
    <nav aria-label="History range" className="mb-4 flex flex-wrap gap-2">
      {historyRanges.map((option) => <Link key={option} to="/admin/inventory" search={{ range: option }}
        onClick={() => setSelectedAt(null)} aria-current={range === option ? "true" : undefined}
        className={buttonVariants({ variant: range === option ? "default" : "outline", size: "sm" })}>
        {historyRangeLabels[option]}
      </Link>)}
    </nav>
    {history.isPending && <p role="status" className="text-sm text-muted-foreground">Loading inventory history…</p>}
    {history.isError && <Alert variant="destructive">
      <AlertTitle>{history.error.message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={() => void history.refetch()}>Retry</Button>
    </Alert>}
    {history.data && <div className="grid gap-3">
      <HistoryChart kind="value" history={history.data} selected={selected} onSelect={(point) => setSelectedAt(point.at)} />
      <HistoryChart kind="stock" history={history.data} selected={selected} onSelect={(point) => setSelectedAt(point.at)} />
      <div aria-live="polite">
        {selected && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
          <Link to="/admin/history/events" search={{ range, at: selected.at }}
            className={buttonVariants({ size: "sm" })}>
            View events
          </Link>
          <time dateTime={selected.at} className="mr-auto text-sm">{dateTime.format(new Date(selected.at))}</time>
          <Button size="sm" variant="ghost" onClick={() => setSelectedAt(null)}>Clear selection</Button>
        </div>}
      </div>
    </div>}
  </section>;
}
