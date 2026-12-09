import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { historyRangeLabels, historyRanges, type HistoryRange } from "@klokkylen/contracts/history";
import type { InventoryView } from "@klokkylen/contracts/valuation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { formatPrice } from "~/catalogue/format";
import { inventoryHistoryQuery } from "./api";
import { HistoryChart } from "./history-chart";

const dateTime = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Oslo",
});

export function InventoryHistorySection({ range, view }: { range: HistoryRange; view: InventoryView }) {
  const [selectedAt, setSelectedAt] = useState<string | null>(null);
  const history = useQuery({ ...inventoryHistoryQuery(range), placeholderData: keepPreviousData });
  const changingRange = history.isPlaceholderData;
  const scope = view === "liquor" ? "liquor" : undefined;
  const eventPoints = history.data?.points.filter(({ hasEvent }) => hasEvent) ?? [];
  const selected = eventPoints.find(({ at }) => at === selectedAt);
  const selectedIndex = eventPoints.findIndex(({ at }) => at === selectedAt);
  const profit = history.data?.estimatedProfit[view];
  return <section aria-labelledby="inventory-history">
    <header className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="inventory-history" className="text-xl font-semibold">Historik</h2>
        <Link to="/admin/history/events" search={{ range, scope }} className={buttonVariants({ variant: "outline" })}>
          Öppna händelselogg
        </Link>
      </div>
    </header>
    <nav aria-label="Historikperiod" className="mb-4 flex flex-wrap gap-2">
      {historyRanges.map((option) => <Link key={option} to="/admin/inventory" search={{ range: option, view }}
        resetScroll={false} onClick={() => setSelectedAt(null)} aria-current={range === option ? "true" : undefined}
        className={buttonVariants({ variant: range === option ? "default" : "outline", size: "sm" })}>
        {historyRangeLabels[option]}
      </Link>)}
    </nav>
    {history.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in lagerhistorik…</p>}
    {history.isError && <Alert variant="destructive">
      <AlertTitle>{history.error.message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={() => void history.refetch()}>Försök igen</Button>
    </Alert>}
    {changingRange && <p role="status" className="mb-2 text-sm text-muted-foreground">Läser in den valda perioden…</p>}
    {history.data && <div inert={changingRange} className="grid gap-3 inert:opacity-60">
      {profit && <section aria-labelledby="estimated-profit" className="rounded-xl border bg-card p-4 sm:p-5">
        <h3 id="estimated-profit" className="font-semibold">Beräknad bruttovinst</h3>
        <p className="text-2xl font-semibold tabular-nums">{profit.amountMinor === null ? "Ej tillgängligt" : formatPrice(profit.amountMinor)}</p>
        <p className="text-sm text-muted-foreground">
          {view === "cans"
            ? "Beräknas utifrån uppskattad försäljning, försäljningspriser och inköpskostnader vid varje inventering under den valda perioden."
            : "Utgår från 20 kr per motsvarande snaps (4 cl vid 40 % alkohol) för flaskor som tömts under perioden."}
        </p>
        {profit.unvalued > 0 && <p className="mt-2 text-sm text-muted-foreground">
          {view === "cans"
            ? `${profit.unvalued.toLocaleString("sv-SE")} burkar ingår inte i beloppet eftersom inköpspris eller försäljningspris saknas.`
            : `${profit.unvalued.toLocaleString("sv-SE")} flaskor saknar uppgift om inköpspris, volym eller alkoholhalt.`}
        </p>}
      </section>}
      {eventPoints.length > 0 && <div className="grid gap-2 rounded-lg border bg-card p-3">
        <div role="group" aria-label="Välj tidpunkt i historiken" className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" className="min-h-11" disabled={selectedIndex === 0}
            onClick={() => setSelectedAt(eventPoints[selectedIndex < 0 ? eventPoints.length - 1 : selectedIndex - 1]!.at)}>
            Föregående händelsetid
          </Button>
          <Button size="sm" variant="outline" className="min-h-11" disabled={selectedIndex < 0 || selectedIndex === eventPoints.length - 1}
            onClick={() => setSelectedAt(eventPoints[selectedIndex + 1]!.at)}>
            Nästa händelsetid
          </Button>
          {selected && <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setSelectedAt(null)}>Rensa markering</Button>}
        </div>
        {selected && <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-sm">Vald tidpunkt: <time dateTime={selected.at}>{dateTime.format(new Date(selected.at))}</time></p>
          <Link to="/admin/history/events" search={{ range, at: selected.at }}
            className={buttonVariants({ size: "sm", className: "min-h-11" })}>
            Visa händelser vid tidpunkten
          </Link>
        </div>}
      </div>}
      <HistoryChart kind="value" view={view} history={history.data} selected={selected} onSelect={(point) => setSelectedAt(point.at)} />
      <HistoryChart kind="stock" view={view} history={history.data} selected={selected} onSelect={(point) => setSelectedAt(point.at)} />
    </div>}
  </section>;
}
