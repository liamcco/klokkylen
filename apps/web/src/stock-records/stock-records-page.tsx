import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronRight, ClipboardList, Package, Plus } from "lucide-react";
import { useState } from "react";
import type { StockPurchaseSummary } from "../../../../shared/stock-purchases";
import type { StockCountSummary } from "../../../../shared/stock-counts";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { productsQuery } from "../catalogue/api";
import { stockPurchasesQuery } from "../stock-purchases/api";
import { StockPurchaseDetails } from "../stock-purchases/stock-purchase-details";
import { StockPurchaseForm } from "../stock-purchases/stock-purchase-form";
import { stockCountsQuery } from "../stock-counts/api";
import { CountDetails } from "../stock-counts/count-details";
import { CountForm } from "../stock-counts/count-form";

const recordTypes = {
  count: { name: "Inventering", create: "Ny inventering", icon: ClipboardList, color: "bg-[#f5ead8] text-[#704719]" },
  "stock-purchase": { name: "Inköp", create: "Nytt inköp", icon: Package, color: "bg-muted text-primary" },
} as const;

type RecordKind = keyof typeof recordTypes;
type RecordFilter = RecordKind | "all";
type StockRecord = { id: string; kind: RecordKind; at: Date };
type RecordSelection = { kind: RecordKind; record?: StockRecord };

const filters = [
  { value: "all", label: "Alla" },
  { value: "count", label: "Inventeringar" },
  { value: "stock-purchase", label: "Inköp" },
] as const;
const timeZone = "Europe/Oslo";
const monthYear = new Intl.DateTimeFormat("sv-SE", { month: "long", year: "numeric", timeZone });
const day = new Intl.DateTimeFormat("sv-SE", { day: "numeric", timeZone });
const weekday = new Intl.DateTimeFormat("sv-SE", { weekday: "short", timeZone });
const clock = new Intl.DateTimeFormat("sv-SE", { timeStyle: "short", timeZone });
const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone });

function recordsByMonth(counts: StockCountSummary[], stockPurchases: StockPurchaseSummary[], filter: RecordFilter) {
  const records: StockRecord[] = [
    ...counts.map(({ id, countedAt }) => ({ id, kind: "count" as const, at: new Date(countedAt) })),
    ...stockPurchases.map(({ id, arrivedAt }) => ({ id, kind: "stock-purchase" as const, at: new Date(arrivedAt) })),
  ];
  records.sort((a, b) => b.at.valueOf() - a.at.valueOf());
  const months = new Map<string, StockRecord[]>();
  for (const record of records) {
    if (filter !== "all" && filter !== record.kind) continue;
    const month = monthYear.format(record.at);
    const group = months.get(month);
    if (group) group.push(record);
    else months.set(month, [record]);
  }
  return months;
}

export function StockRecordsPage() {
  const navigate = useNavigate({ from: "/admin/stock-records" });
  const { liquorBarcode } = useSearch({ from: "/admin/stock-records" });
  const [filter, setFilter] = useState<RecordFilter>("all");
  const [selection, setSelection] = useState<RecordSelection | null>(() => liquorBarcode ? { kind: "stock-purchase" } : null);
  const catalogue = useQuery(productsQuery);
  const counts = useQuery(stockCountsQuery);
  const stockPurchases = useQuery(stockPurchasesQuery);
  const months = recordsByMonth(counts.data ?? [], stockPurchases.data ?? [], filter);
  const type = selection && recordTypes[selection.kind];
  const record = selection?.record;
  function clearLiquorBarcode() {
    if (liquorBarcode) void navigate({ search: {}, replace: true });
  }

  function close() {
    setSelection(null);
    clearLiquorBarcode();
  }

  function showSavedRecord(kind: RecordKind, id: string, value: string) {
    setSelection((current) => current === selection ? { kind, record: { id, kind, at: new Date(value) } } : current);
    clearLiquorBarcode();
  }

  return (
    <>
      <header className="grid gap-5 border-b border-primary/25 pb-5 sm:flex sm:items-end sm:justify-between">
        <h1>Inventeringar och inköp</h1>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button type="button" variant="outline" size="lg" className="h-11 px-2 sm:px-4"
            aria-haspopup="dialog" onClick={() => setSelection({ kind: "count" })}>
            <Plus aria-hidden="true" /> Ny inventering
          </Button>
          <Button type="button" size="lg" className="h-11 px-2 sm:px-4" aria-haspopup="dialog"
            disabled={!catalogue.data} onClick={() => setSelection({ kind: "stock-purchase" })}>
            <Plus aria-hidden="true" /> Registrera inköp
          </Button>
        </div>
      </header>

      <div className="my-4 flex flex-wrap gap-1.5" role="group" aria-label="Filtrera inventeringar och inköp">
        {filters.map(({ value, label }) => (
          <Button key={value} type="button" variant={filter === value ? "secondary" : "ghost"}
            className="min-h-10 rounded-md aria-pressed:font-semibold" aria-pressed={filter === value}
            onClick={() => setFilter(value)}>{label}</Button>
        ))}
      </div>

      <div className="grid gap-5">
        {catalogue.isError && <RecordsError message={catalogue.error.message} retry={() => void catalogue.refetch()} />}
        {(counts.isPending || stockPurchases.isPending) && <p role="status" className="text-sm text-muted-foreground">Läser in inventeringar och inköp…</p>}
        {counts.isError && <RecordsError message={counts.error.message} retry={() => void counts.refetch()} />}
        {stockPurchases.isError && <RecordsError message={stockPurchases.error.message} retry={() => void stockPurchases.refetch()} />}
        {counts.isSuccess && stockPurchases.isSuccess && months.size === 0 && (
          <p className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground" role="status">
            {filter === "all" ? "Inga inventeringar eller inköp ännu." : filter === "count" ? "Inga inventeringar ännu." : "Inga inköp ännu."}
          </p>
        )}
        {[...months].map(([month, records]) => (
          <section key={month} className="overflow-hidden rounded-xl border bg-card">
            <h2 className="border-b bg-muted/45 px-4 py-2.5 text-sm font-semibold capitalize sm:px-5">{month}</h2>
            <ul className="divide-y">
              {records.map((entry) => {
                const { id, kind, at } = entry;
                const { name, icon: Icon, color } = recordTypes[kind];
                return (
                  <li key={`${kind}-${id}`}>
                    <Button type="button" variant="ghost" aria-haspopup="dialog"
                      className="h-auto min-h-17 w-full justify-start gap-3 rounded-none px-3 py-2 text-left focus-visible:ring-inset sm:gap-4 sm:px-5"
                      disabled={kind === "stock-purchase" && !catalogue.data}
                      onClick={() => setSelection({ kind, record: entry })}>
                      <time dateTime={at.toISOString()} className="grid w-12 shrink-0 justify-items-center border-r pr-2 leading-none sm:w-16 sm:pr-4">
                        <span className="sr-only">{dateTime.format(at)}</span>
                        <span aria-hidden="true" className="text-xl font-semibold tabular-nums">{day.format(at)}</span>
                        <span aria-hidden="true" className="mt-1 text-xs text-muted-foreground">{weekday.format(at)}</span>
                      </time>
                      <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${color}`}>
                        <Icon aria-hidden="true" />
                      </span>
                      <span className="font-semibold">{name}</span>
                      <span aria-hidden="true" className="ml-auto text-sm text-muted-foreground tabular-nums">{clock.format(at)}</span>
                      <ChevronRight aria-hidden="true" className="text-muted-foreground" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <AppDialog open={Boolean(selection)} onClose={close} wide
        title={(record ? type?.name : type?.create) ?? "Inventeringar och inköp"}
        description={record ? dateTime.format(record.at) : undefined}>
        {selection?.kind === "count" && (record
          ? <CountDetails id={record.id} />
          : <CountForm onCancel={close} onSave={(id, at) => showSavedRecord("count", id, at)} />)}
        {selection?.kind === "stock-purchase" && !catalogue.data && <>
          {catalogue.isError ? <RecordsError message={catalogue.error.message} retry={() => void catalogue.refetch()} />
            : <p role="status">Läser in produktkatalogen…</p>}
        </>}
        {selection?.kind === "stock-purchase" && catalogue.data && (record
          ? <StockPurchaseDetails id={record.id} catalogue={catalogue.data}
              onSave={(id, at) => showSavedRecord("stock-purchase", id, at)} />
          : <StockPurchaseForm catalogue={catalogue.data} initialLiquorBarcode={liquorBarcode} onCancel={close}
              onSave={(id, at) => showSavedRecord("stock-purchase", id, at)} />)}
      </AppDialog>
    </>
  );
}

function RecordsError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>{message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={retry}>Försök igen</Button>
    </Alert>
  );
}
