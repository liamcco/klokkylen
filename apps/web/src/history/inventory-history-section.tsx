import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { historyRangeLabels, historyRanges, type HistoryRange, type InventoryHistory } from "../../../../shared/history";
import type { InventoryView } from "../../../../shared/valuation";
import { apiRequest } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { formatPrice } from "../catalogue/format";
import { HistoryChart } from "./history-chart";

const dateTime = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Oslo",
});

export function InventoryHistorySection({ range, view }: { range: HistoryRange; view: InventoryView }) {
  const [selectedAt, setSelectedAt] = useState<string | null>(null);
  const history = useQuery({
    queryKey: ["history", range],
    queryFn: ({ signal }) => apiRequest<InventoryHistory>(`/history?range=${range}`, "Det gick inte att läsa in lagerhistoriken.", { signal }),
  });
  const selected = history.data?.points.find(({ at, hasEvent }) => at === selectedAt && hasEvent);
  const profit = history.data?.estimatedProfit[view];
  return <section aria-labelledby="inventory-history">
    <header className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="inventory-history" className="text-xl font-semibold">Historik</h2>
        <Link to="/admin/history/events" search={{ range }} className={buttonVariants({ variant: "outline" })}>
          Öppna händelselogg
        </Link>
      </div>
    </header>
    <nav aria-label="Historikperiod" className="mb-4 flex flex-wrap gap-2">
      {historyRanges.map((option) => <Link key={option} to="/admin/inventory" search={{ range: option, view }}
        onClick={() => setSelectedAt(null)} aria-current={range === option ? "true" : undefined}
        className={buttonVariants({ variant: range === option ? "default" : "outline", size: "sm" })}>
        {historyRangeLabels[option]}
      </Link>)}
    </nav>
    {history.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in lagerhistorik…</p>}
    {history.isError && <Alert variant="destructive">
      <AlertTitle>{history.error.message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={() => void history.refetch()}>Försök igen</Button>
    </Alert>}
    {history.data && <div className="grid gap-3">
      {profit && <section aria-labelledby="estimated-profit" className="rounded-xl border bg-card p-4 sm:p-5">
        <h3 id="estimated-profit" className="font-semibold">Beräknad bruttovinst</h3>
        <p className="text-2xl font-semibold tabular-nums">{profit.amountMinor === null ? "Ej tillgängligt" : formatPrice(profit.amountMinor)}</p>
        <p className="text-sm text-muted-foreground">
          {view === "cans"
            ? "Beräknas utifrån uppskattad försäljning, försäljningspriser och inköpskostnader vid varje inventering under den valda perioden."
            : "Utgår från att varje flaska som tömts under perioden sålts som motsvarande snapsvolym."}
        </p>
        {profit.unvalued > 0 && <p className="mt-2 text-sm text-muted-foreground">
          {profit.unvalued.toLocaleString("sv-SE")} {view === "cans" ? "drycker" : "flaskor"} saknas eftersom uppgifter fattas.
        </p>}
      </section>}
      <HistoryChart kind="value" view={view} history={history.data} selected={selected} onSelect={(point) => setSelectedAt(point.at)} />
      <HistoryChart kind="purchase" view={view} history={history.data} selected={selected} onSelect={(point) => setSelectedAt(point.at)} />
      <HistoryChart kind="stock" view={view} history={history.data} selected={selected} onSelect={(point) => setSelectedAt(point.at)} />
      <div aria-live="polite">
        {selected && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
          <Link to="/admin/history/events" search={{ range, at: selected.at }}
            className={buttonVariants({ size: "sm" })}>
            Visa händelser
          </Link>
          <time dateTime={selected.at} className="mr-auto text-sm">{dateTime.format(new Date(selected.at))}</time>
          <Button size="sm" variant="ghost" onClick={() => setSelectedAt(null)}>Rensa markering</Button>
        </div>}
      </div>
    </div>}
  </section>;
}
