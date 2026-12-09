import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { historyRangeLabels, historyRanges, type HistoryPoint, type HistoryRange } from "@klokkylen/contracts/history";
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
  const selected = history.data?.points.find(({ at, hasEvent }) => hasEvent && at === selectedAt);
  const profit = history.data?.estimatedProfit[view];

  function selectPoint({ at }: HistoryPoint) {
    setSelectedAt((current) => current === at ? null : at);
  }

  return <section aria-labelledby="inventory-history">
    <header className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="inventory-history" className="text-xl font-semibold">Historik</h2>
        <Link to="/admin/events" search={{ range, scope }} className={buttonVariants({ variant: "outline" })}>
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
            : "Beräknas för flaskor som tömts under perioden, med det försäljningspris per motsvarande snaps som gällde när flaskan tömdes."}
        </p>
        {profit.unvalued > 0 && <p className="mt-2 text-sm text-muted-foreground">
          {view === "cans"
            ? `${profit.unvalued.toLocaleString("sv-SE")} burkar ingår inte i beloppet eftersom inköpspris eller försäljningspris saknas.`
            : `${profit.unvalued.toLocaleString("sv-SE")} flaskor saknar uppgift om inköpspris, volym eller alkoholhalt.`}
        </p>}
      </section>}
      {selected && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
        <p role="status" className="text-sm">Vald tidpunkt <time dateTime={selected.at}>{dateTime.format(new Date(selected.at))}</time></p>
        <Link to="/admin/events" search={{ range, scope, at: selected.at }}
          className={buttonVariants({ size: "sm", className: "min-h-11" })}>
          Visa händelser vid tidpunkten
        </Link>
      </div>}
      <HistoryChart kind="value" view={view} history={history.data} selected={selected} onSelect={selectPoint} />
      <HistoryChart kind="stock" view={view} history={history.data} selected={selected} onSelect={selectPoint} />
    </div>}
  </section>;
}
