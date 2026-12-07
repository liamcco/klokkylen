import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, ClipboardList, Package, Plus } from "lucide-react";
import { useState } from "react";
import type { ShipmentSummary } from "../../../../shared/shipments";
import type { StockCountSummary } from "../../../../shared/stock-counts";
import { Badge } from "~/shared/ui/badge";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { productsQuery } from "../catalogue/api";
import { shipmentRequest } from "../shipments/api";
import { ShipmentDetails } from "../shipments/shipment-details";
import { ShipmentForm } from "../shipments/shipment-form";
import { stockCountRequest } from "../stock-counts/api";
import { CountDetails } from "../stock-counts/count-details";
import { CountForm } from "../stock-counts/count-form";

type RecordKind = "count" | "shipment";
type StockRecord = { id: string; kind: RecordKind; at: Date };

const monthYear = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "Europe/Oslo" });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });

function recordsByMonth(counts: StockCountSummary[], shipments: ShipmentSummary[]) {
  const records: StockRecord[] = [
    ...counts.map(({ id, countedAt }) => ({ id, kind: "count" as const, at: new Date(countedAt) })),
    ...shipments.map(({ id, arrivedAt }) => ({ id, kind: "shipment" as const, at: new Date(arrivedAt) })),
  ];
  records.sort((a, b) => b.at.valueOf() - a.at.valueOf());
  const months = new Map<string, StockRecord[]>();
  for (const record of records) {
    const month = monthYear.format(record.at);
    const group = months.get(month);
    if (group) group.push(record);
    else months.set(month, [record]);
  }
  return months;
}

export function StockRecordsPage() {
  const [creating, setCreating] = useState<RecordKind | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const catalogue = useQuery(productsQuery);
  const counts = useQuery({
    queryKey: ["stock-counts"],
    queryFn: ({ signal }) => stockCountRequest<StockCountSummary[]>("", { signal }),
  });
  const shipments = useQuery({
    queryKey: ["shipments"],
    queryFn: ({ signal }) => shipmentRequest<ShipmentSummary[]>("", { signal }),
  });
  const months = recordsByMonth(counts.data ?? [], shipments.data ?? []);
  const nav = buttonVariants({ variant: "link", className: "px-0" });

  function start(kind: RecordKind) {
    setSelected(null);
    setCreating(kind);
  }

  function showSavedRecord(kind: RecordKind, id: string) {
    setCreating(null);
    setSelected(`${kind}-${id}`);
  }

  return (
    <main className="page-shell max-w-[56rem]">
      <header className="mb-6">
        <nav aria-label="Navigation" className="mb-2 flex flex-wrap gap-x-4">
          <Link to="/" className={nav}><ArrowLeft data-icon="inline-start" /> Klokkylen</Link>
          <Link to="/admin/products" className={nav}>Product catalogue</Link>
          <Link to="/admin/liquor" className={nav}>Liquor</Link>
          <Link to="/admin/inventory" search={{ range: "30" }} className={nav}>Inventory</Link>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>Stock records</h1>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={creating !== null} onClick={() => start("count")}>
              <Plus data-icon="inline-start" /> New stock count
            </Button>
            <Button type="button" disabled={creating !== null || !catalogue.data} onClick={() => start("shipment")}>
              <Plus data-icon="inline-start" /> New shipment
            </Button>
          </div>
        </div>
      </header>
      <div className="grid gap-6">
        {catalogue.isError && <RecordsError message={catalogue.error.message} retry={() => void catalogue.refetch()} />}
        {creating === "count" && <CountForm onCancel={() => setCreating(null)}
          onSave={(id) => showSavedRecord("count", id)} />}
        {creating === "shipment" && catalogue.data && <ShipmentForm catalogue={catalogue.data}
          onCancel={() => setCreating(null)} onSave={(id) => showSavedRecord("shipment", id)} />}
        <div className="grid gap-4">
          {(counts.isPending || shipments.isPending) && <p role="status" className="text-sm text-muted-foreground">Loading stock records…</p>}
          {counts.isError && <RecordsError message={counts.error.message} retry={() => void counts.refetch()} />}
          {shipments.isError && <RecordsError message={shipments.error.message} retry={() => void shipments.refetch()} />}
          {counts.isSuccess && shipments.isSuccess && months.size === 0 && (
            <p className="text-sm text-muted-foreground">No stock counts or shipments yet.</p>
          )}
          {[...months].map(([month, records]) => (
            <section key={month}>
              <h2 className="mb-2 text-lg font-semibold">{month}</h2>
              <ul className="divide-y rounded-xl border bg-card">
                {records.map(({ id, kind, at }) => {
                  const key = `${kind}-${id}`;
                  const expanded = selected === key;
                  return (
                    <li key={key}>
                      <Button type="button" variant="ghost" aria-expanded={expanded}
                        className="group h-auto w-full justify-start gap-x-3 p-3 text-left whitespace-normal sm:px-4"
                        disabled={creating !== null || (kind === "shipment" && !catalogue.data)}
                        onClick={() => setSelected(expanded ? null : key)}>
                        {kind === "count" ? (
                          <Badge variant="outline"><ClipboardList data-icon="inline-start" />Stock count</Badge>
                        ) : (
                          <Badge variant="secondary"><Package data-icon="inline-start" />Shipment</Badge>
                        )}
                        <time dateTime={at.toISOString()} className="tabular-nums">{dateTime.format(at)}</time>
                        <ChevronDown aria-hidden="true" className="ml-auto shrink-0 group-aria-expanded:rotate-180" />
                      </Button>
                      {expanded && kind === "count" && <CountDetails id={id} />}
                      {expanded && kind === "shipment" && catalogue.data && (
                        <ShipmentDetails id={id} catalogue={catalogue.data} onSave={(saved) => showSavedRecord("shipment", saved)} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}

function RecordsError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>{message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={retry}>Retry</Button>
    </Alert>
  );
}
