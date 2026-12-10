import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import {
  ChevronRight, ClipboardCheck, GlassWater, Gift, PackageOpen, Receipt, ShoppingCart, Tag, Trash2, type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { recordKindLabels, type RecordDetail, type RecordKind, type RecordSummary } from "@klokkylen/contracts/ledger";
import type { ProductList } from "@klokkylen/contracts/catalogue";
import type { WriteOffKind } from "@klokkylen/contracts/write-offs";
import { catalogueRequest, productsQuery } from "~/catalogue/api";
import { formatDate, formatPrice, readPriceFields } from "~/catalogue/format";
import { saveBottleAction } from "~/liquor/api";
import { bottleLabel } from "~/liquor/format";
import { localDateTime, readLocalDateTime } from "~/shared/date-time";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { refreshInventory } from "~/inventory/cache";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { DatePicker, DateTimeField } from "~/shared/ui/date-picker";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { cn } from "~/shared/utils";
import { CountDetails } from "~/stock-counts/count-details";
import { CountForm } from "~/stock-counts/count-form";
import { StockPurchaseDetails } from "~/stock-purchases/stock-purchase-details";
import { StockPurchaseForm } from "~/stock-purchases/stock-purchase-form";
import { WriteOffDetails } from "~/write-offs/write-off-details";
import { WriteOffForm, type WriteOffPrefill } from "~/write-offs/write-off-form";
import { recordQuery, recordsPageSize, recordsQuery, voidRecord } from "./api";
import { Facts, MovementList, SectionHeading, Time, VoidedNotice } from "./detail-ui";
import { RecordFilters } from "./record-date-filter";
import { filtersOf, isFiltered, type RecordLogFilters, type StockRecordsSearch } from "./search";

const route = getRouteApi("/admin/records");
const labels = recordKindLabels;
const icons: Record<RecordKind, LucideIcon> = {
  "stock-purchase": ShoppingCart, "stock-count": ClipboardCheck, waste: Trash2, representation: Gift,
  "bottle-opening": PackageOpen, "bottle-emptying": GlassWater, price: Tag, sale: Receipt,
};
const osloDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Oslo" });
const dayLabel = new Intl.DateTimeFormat("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Oslo" });
const clock = new Intl.DateTimeFormat("sv-SE", { timeStyle: "short", timeZone: "Europe/Oslo" });

function heading(value: string) {
  const day = osloDay.format(new Date(value));
  if (day === osloDay.format(new Date())) return "Idag";
  if (day === osloDay.format(new Date(Date.now() - 86_400_000))) return "Igår";
  return dayLabel.format(new Date(value));
}

function byDay(records: RecordSummary[]) {
  const days: { key: string; title: string; records: RecordSummary[] }[] = [];
  for (const record of records) {
    const key = osloDay.format(new Date(record.effectiveAt));
    const last = days.at(-1);
    if (last?.key === key) last.records.push(record);
    else days.push({ key, title: heading(record.effectiveAt), records: [record] });
  }
  return days;
}

function drinks(names: string[]) {
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} + ${names.length - 2} till`;
}

export function RecordsPage() {
  const navigate = route.useNavigate();
  const queryClient = useQueryClient();
  const search = route.useSearch();
  const { draft, liquorBarcode, record } = search;
  const filters = filtersOf(search);
  const filtered = isFiltered(filters);
  const filterKey = JSON.stringify(filters);
  const [limit, setLimit] = useState({ key: filterKey, count: recordsPageSize });
  const count = limit.key === filterKey ? limit.count : recordsPageSize;
  const [filterReset, setFilterReset] = useState(0);
  const [selected, setSelected] = useState<string | null>(record?.id ?? null);
  const [writeOffRedo, setWriteOffRedo] = useState<{ kind: WriteOffKind; prefill: WriteOffPrefill }>();
  const records = useQuery(recordsQuery(filters, count));
  const products = useQuery(productsQuery);
  const close = () => { void navigate({ search: (previous) => filtersOf(previous), replace: true, resetScroll: false }); };
  function changeFilters(patch: Partial<RecordLogFilters>) {
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true, resetScroll: false });
  }
  function redo(draft: NonNullable<StockRecordsSearch["draft"]>) {
    setSelected(null);
    void navigate({ search: (previous) => ({ ...filtersOf(previous), draft }), replace: true, resetScroll: false });
  }
  const creation = draft ?? (liquorBarcode ? "stock-purchase" : undefined);
  const days = records.data ? byDay(records.data) : [];
  const mayHaveMore = records.data !== undefined && records.data.length >= count;
  return <section className="grid gap-4" aria-labelledby="records-title">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 id="records-title">Händelser</h1>
      <div className="flex gap-2">
        <Button variant="outline" className="h-11" onClick={() => void navigate({ search: (previous) => ({ ...filtersOf(previous), draft: "count" }), resetScroll: false })}>Ny inventering</Button>
        <Button className="h-11" onClick={() => void navigate({ search: (previous) => ({ ...filtersOf(previous), draft: "stock-purchase" }), resetScroll: false })}>Registrera inköp</Button>
      </div>
    </header>
    <div>
      <RecordFilters key={filterReset} search={filters} onChange={changeFilters} searching={records.isPlaceholderData} />
      {filtered && <div className="mt-2 flex flex-wrap items-center gap-x-3 text-sm">
        <Button variant="ghost" onClick={() => { setFilterReset((value) => value + 1); void navigate({ search: (previous) => ({ ...previous, ...Object.fromEntries(Object.keys(filters).map((key) => [key, undefined])) }), replace: true, resetScroll: false }); }}>Rensa filter</Button>
      </div>}
    </div>
    {records.isError && <Alert variant="destructive">
      <AlertTitle>{records.error.message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={() => void records.refetch()}>Försök igen</Button>
    </Alert>}
    {records.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in händelser…</p>}
    {records.data?.length === 0 && <p role="status" className="rounded-xl border bg-card p-6 text-sm">
      {filtered ? "Inga händelser matchar filtren." : "Inga händelser har registrerats."}
    </p>}
    <div className={records.isPlaceholderData ? "grid gap-5 opacity-60" : "grid gap-5"} aria-busy={records.isPlaceholderData}>
      {days.map((day) => <section key={day.key} aria-label={day.title} className="grid gap-2">
        <h2 className="px-1 text-sm font-semibold text-muted-foreground first-letter:uppercase">{day.title}</h2>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {day.records.map((item) => <li key={item.id}><RecordRow item={item} onOpen={() => setSelected(item.id)} /></li>)}
        </ul>
      </section>)}
    </div>
    {mayHaveMore && <Button variant="outline" className="h-11 justify-self-center" disabled={records.isPlaceholderData}
      onClick={() => setLimit({ key: filterKey, count: count + recordsPageSize })}>Visa fler händelser</Button>}
    {selected && <RecordDetails key={selected} id={selected} catalogue={products.data}
      onRedo={redo}
      onRedoWriteOff={(kind, prefill) => { setSelected(null); setWriteOffRedo({ kind, prefill }); }}
      onClose={() => { setSelected(null); if (record) close(); void queryClient.invalidateQueries({ queryKey: ["records"] }); }} />}
    <AppDialog open={Boolean(creation)} onClose={close} wide title={creation === "count" ? "Ny inventering" : "Registrera inköp"}>
      {!products.data && <p role="status">Läser in produktkatalogen…</p>}
      {creation === "count" && products.data && <CountForm catalogue={products.data} onCancel={close} onSave={id => { close(); setSelected(id); }} />}
      {creation === "stock-purchase" && products.data && <StockPurchaseForm catalogue={products.data} initialLiquorBarcode={liquorBarcode} onCancel={close} onSave={id => { close(); setSelected(id); }} />}
    </AppDialog>
    <AppDialog open={Boolean(writeOffRedo)} onClose={() => setWriteOffRedo(undefined)} wide
      title={writeOffRedo?.kind === "representation" ? "Ny representation" : "Nytt svinn"}>
      {writeOffRedo && products.data && <WriteOffForm kind={writeOffRedo.kind} catalogue={products.data} prefill={writeOffRedo.prefill}
        onCancel={() => setWriteOffRedo(undefined)}
        onSave={(id) => { setWriteOffRedo(undefined); setSelected(id); void queryClient.invalidateQueries({ queryKey: ["records"] }); }} />}
    </AppDialog>
  </section>;
}

function RecordRow({ item, onOpen }: { item: RecordSummary; onOpen: () => void }) {
  const Icon = icons[item.kind];
  const voided = item.status === "void";
  const title = item.fromReport ? "Inventering från rapport" : recordKindLabels[item.kind];
  const summary = item.kind === "price" && item.priceMinor !== null
    ? `${drinks(item.productNames)} · ${formatPrice(item.priceMinor)}`
    : drinks(item.productNames);
  return <button type="button" onClick={onOpen}
    className="grid min-h-16 w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-3 text-left hover:bg-muted/55 focus-visible:-outline-offset-2 sm:px-4">
    <span aria-hidden="true" className={cn("flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary", voided && "bg-muted text-muted-foreground")}>
      <Icon className="size-5" />
    </span>
    <span className="min-w-0">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className={cn("font-semibold", voided && "text-muted-foreground line-through")}>{title}</span>
        {voided && <Badge variant="destructive">Makulerad</Badge>}
      </span>
      {summary && <span className={cn("block truncate text-sm", voided && "text-muted-foreground")}>{summary}</span>}
      <span className="block truncate text-xs text-muted-foreground">
        {item.supplierName && `${item.supplierName} · `}{item.savedBy ?? "Okänd"}
      </span>
    </span>
    <span className="flex items-center gap-1 self-start pt-0.5 text-sm tabular-nums text-muted-foreground">
      {item.kind === "price" ? "" : clock.format(new Date(item.effectiveAt))}
      <ChevronRight aria-hidden="true" className="size-4 text-primary" />
    </span>
  </button>;
}

function RecordDetails({ id, catalogue, onRedo, onRedoWriteOff, onClose }: {
  id: string;
  catalogue: ProductList | undefined;
  onRedo: (draft: NonNullable<StockRecordsSearch["draft"]>) => void;
  onRedoWriteOff: (kind: WriteOffKind, prefill: WriteOffPrefill) => void;
  onClose: () => void;
}) {
  const detail = useQuery(recordQuery(id));
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [redoAfterVoid, setRedoAfterVoid] = useState(false);
  const [redoing, setRedoing] = useState(false);
  const mutation = useMutation({ mutationFn: () => voidRecord(id, { reason }), onSuccess: async () => {
    await Promise.all([
      refreshInventory(client),
      client.invalidateQueries({ queryKey: ["write-offs"] }),
      client.invalidateQueries({ queryKey: ["selling-prices"] }),
      client.invalidateQueries({ queryKey: ["stock-purchases"] }),
      client.invalidateQueries({ queryKey: ["record", id] }),
    ]);
    setConfirm(false);
    if (redoAfterVoid) setRedoing(true);
  } });
  const item = detail.data;
  const writeOffKind = item?.kind === "waste" || item?.kind === "representation" ? item.kind : undefined;
  const specialized = item?.kind === "stock-count" || item?.kind === "stock-purchase" || Boolean(writeOffKind);
  const canRedo = Boolean(item?.price || item?.bottleAction);
  const productName = (productId: string | undefined) => catalogue?.products.find(p => p.id === productId)?.name;
  const voided = item?.status === "void";
  return <AppDialog open onClose={onClose} wide title={item ? (item.fromReport ? "Inventering från rapport" : recordKindLabels[item.kind]) : "Händelse"}>
    {detail.isPending && <p role="status">Läser in händelsen…</p>}
    {detail.isError && <Alert variant="destructive">
      <AlertTitle>{detail.error.message}</AlertTitle>
      <Button variant="link" className="w-fit px-0" onClick={() => void detail.refetch()}>Försök igen</Button>
    </Alert>}
    {item && <div className="grid gap-4 text-sm">
      {item.kind === "stock-count" && <CountDetails id={id} inline onRedo={() => onRedo("count")} />}
      {item.kind === "stock-purchase" && (catalogue
        ? <StockPurchaseDetails id={id} catalogue={catalogue} inline onRedo={() => onRedo("stock-purchase")} />
        : <p role="status">Läser in produktkatalogen…</p>)}
      {writeOffKind && (catalogue
        ? <WriteOffDetails kind={writeOffKind} id={id} catalogue={catalogue} onRedo={(prefill) => onRedoWriteOff(writeOffKind, prefill)} />
        : <p role="status">Läser in produktkatalogen…</p>)}
      {!specialized && <>
        {voided && <VoidedNotice at={item.voidedAt} by={item.voidedBy} reason={item.voidReason} />}
        {item.price && <div className="grid gap-1 rounded-xl border bg-muted/40 px-4 py-4">
          <p className="text-3xl font-semibold tabular-nums">{formatPrice(item.price.amountMinor)}</p>
          <p className="font-medium wrap-anywhere">{productName(item.price.productId) ?? "Dryck"}</p>
          <p className="text-muted-foreground">Gäller från {formatDate(item.price.effectiveDate)}</p>
        </div>}
        {item.bottleAction && <div className="grid gap-1 rounded-xl border bg-muted/40 px-4 py-4">
          <p className="text-lg font-semibold wrap-anywhere">{productName(item.bottleAction.productId) ?? "Sprit"}</p>
          <p className="text-muted-foreground">{bottleLabel(item.bottleAction.bottleId)} · {item.kind === "bottle-opening" ? "öppnades" : "tömdes"}</p>
        </div>}
        <Facts items={[
          item.kind !== "price" && { label: "Gäller", value: <Time value={item.effectiveAt} /> },
          { label: "Sparad", value: <><Time value={item.recordedAt} /><span className="block text-xs font-normal text-muted-foreground">av {item.savedBy ?? "Okänd"}</span></>, wide: item.kind === "price" },
          item.backdatingReason && { label: "Anledning till bakdatering", value: item.backdatingReason, wide: true },
          item.note && { label: "Anteckning", value: item.note, wide: true },
        ]} />
        {item.movements.length > 0 && <div className="grid gap-2">
          <SectionHeading>Lagerrörelser</SectionHeading>
          <MovementList movements={item.movements} voided={voided} />
        </div>}
        {item.movements.length === 0 && !item.price && <p className="text-muted-foreground">Händelsen påverkade inte lagret.</p>}
        {item.status === "saved" && confirm && <form className="grid gap-3 rounded-xl border bg-muted/40 p-3" onSubmit={e => { e.preventDefault(); mutation.mutate(); }}>
          <label className="grid gap-1.5 font-medium">Anledning till makulering
            <Input className="h-11 bg-card" required maxLength={500} autoFocus value={reason} onChange={e => setReason(e.target.value)} />
          </label>
          {mutation.isError && <Alert variant="destructive"><AlertTitle>{mutation.error.message}</AlertTitle></Alert>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => setConfirm(false)}>Avbryt</Button>
            <Button type="submit" variant="destructive" className="h-11" disabled={mutation.isPending || !reason.trim()}>{redoAfterVoid ? "Makulera och gör om" : "Bekräfta makulering"}</Button>
          </div>
        </form>}
        {item.status === "saved" && !confirm && <div className="dialog-actions">
          <Button variant="ghost" className="h-11" onClick={() => { setRedoAfterVoid(false); setConfirm(true); }}>Makulera</Button>
          {canRedo && <Button variant="outline" className="h-11" onClick={() => { setRedoAfterVoid(true); setConfirm(true); }}>Makulera och gör om</Button>}
        </div>}
        {canRedo && voided && !redoing && <div className="dialog-actions"><Button variant="outline" className="h-11" onClick={() => setRedoing(true)}>Gör om</Button></div>}
        {redoing && <RedoForm item={item} onCancel={() => setRedoing(false)} onSave={async () => { await refreshInventory(client); await client.invalidateQueries({ queryKey: ["selling-prices"] }); onClose(); }} />}
      </>}
    </div>}
  </AppDialog>;
}

export function RedoForm({ item, onCancel, onSave }: { item: RecordDetail; onCancel: () => void; onSave: () => Promise<void> }) {
  const initial = new Date(item.effectiveAt);
  const [amount, setAmount] = useState(item.price ? (item.price.amountMinor / 100).toFixed(2) : "");
  const [date, setDate] = useState(item.price?.effectiveDate ?? "");
  const [effectiveAt, setEffectiveAt] = useState(localDateTime(initial));
  const [reason, setReason] = useState(item.backdatingReason ?? "");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, []);
  const save = useMutation({ mutationFn: async () => {
    if (item.price) {
      const path = `/${item.price.productId}/prices`;
      return submitInventoryOperation("price" + path, readPriceFields({ amount, effectiveDate: date }), request => catalogueRequest(path, request));
    }
    if (!item.bottleAction || (item.kind !== "bottle-opening" && item.kind !== "bottle-emptying")) throw new Error("Händelsen kan inte göras om.");
    return saveBottleAction(item.bottleAction.bottleId, item.kind, {
      effectiveAt: readLocalDateTime(effectiveAt, "tid", initial).toISOString(), backdatingReason: reason || null,
    });
  }, onSuccess: onSave });
  const timeField = { name: "effectiveAt", state: { value: effectiveAt, meta: { errors: [] } }, handleBlur: () => {}, handleChange: setEffectiveAt };
  const noun = item.price ? "pris" : item.kind === "bottle-opening" ? "öppning av flaska" : "tömning av flaska";
  return <form ref={form} className="grid gap-4 rounded-xl border bg-muted/40 p-3 sm:p-4" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
    <div className="grid gap-0.5">
      <h3 className="text-base font-semibold">Gör om {noun}</h3>
      <p className="text-sm text-muted-foreground">Sparas som en ny händelse. Den makulerade ligger kvar i historiken.</p>
    </div>
    <fieldset disabled={save.isPending} className="grid gap-4">
      {item.price ? <>
        <label className="grid gap-1.5 text-sm font-medium">Pris (SEK)
          <Input className="h-11 bg-card tabular-nums" required inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
        </label>
        <div className="grid gap-1.5 text-sm font-medium">
          <Label htmlFor="redo-effective-date">Gäller från</Label>
          <DatePicker id="redo-effective-date" value={date} onChange={setDate} placeholder="Välj datum" />
        </div>
      </> : <>
        <DateTimeField field={timeField} label="Tid" />
        <label className="grid gap-1.5 text-sm font-medium">Anledning till bakdatering
          <Input className="h-11 bg-card" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
          <span className="text-xs font-normal text-muted-foreground">Krävs om tiden ligger mer än 7 dagar bakåt.</span>
        </label>
      </>}
    </fieldset>
    {save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Avbryt</Button>
      <Button type="submit" className="h-11" disabled={save.isPending}>{save.isPending ? "Sparar…" : "Spara"}</Button>
    </div>
  </form>;
}
