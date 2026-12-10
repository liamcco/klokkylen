import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { historyRangeLabels, type HistoryPoint, type HistoryRange } from "@klokkylen/contracts/history";
import type { InventoryView } from "@klokkylen/contracts/valuation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { formatPrice } from "~/catalogue/format";
import { inventoryHistoryQuery } from "./api";
import { HistoryChart } from "./history-chart";

const inventoryHistoryPresets = ["24h", "7", "30", "all"] as const satisfies readonly HistoryRange[];

function formatUnrecordedSales(quantity: number, view: InventoryView) {
  return view === "liquor" ? `${(quantity / 10).toLocaleString("sv-SE")} cl` : `${quantity.toLocaleString("sv-SE")} drycker`;
}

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
      {inventoryHistoryPresets.map((option) => <Link key={option} to="/admin/inventory" search={{ range: option, view }}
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
        <h3 id="estimated-profit" className="font-semibold">Beräknad vinst</h3>
        <p className="text-2xl font-semibold tabular-nums">{profit.amountMinor === null ? "Ej tillgängligt" : formatPrice(profit.amountMinor)}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Oregistrerad försäljning: {formatUnrecordedSales(profit.unrecordedSales, view)}
        </p>
        {profit.unvalued !== 0 && <p className="mt-1 text-sm text-muted-foreground">
          {formatUnrecordedSales(profit.unvalued, view)} saknar försäljningspris.
        </p>}
      </section>}
      <HistoryChart kind="value" view={view} history={history.data} selected={selected} onSelect={selectPoint} />
      <HistoryChart kind="stock" view={view} history={history.data} selected={selected} onSelect={selectPoint} />
    </div>}
  </section>;
}
