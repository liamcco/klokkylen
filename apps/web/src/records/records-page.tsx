import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useState } from "react";
import type { RecordKind, RecordStatus } from "@klokkylen/contracts/ledger";
import { productsQuery } from "~/catalogue/api";
import { refreshInventory } from "~/inventory/cache";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { CountForm } from "~/stock-counts/count-form";
import { StockPurchaseForm } from "~/stock-purchases/stock-purchase-form";
import { recordQuery, recordsQuery, voidRecord } from "./api";

const route = getRouteApi("/admin/records");
const labels: Record<RecordKind, string> = {
  "stock-purchase": "Inköp", "stock-count": "Inventering", waste: "Svinn", representation: "Representation",
  "bottle-opening": "Öppna flaska", "bottle-emptying": "Töm flaska", price: "Pris", sale: "Försäljning",
};
const time = (value: string) => new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" }).format(new Date(value));

export function RecordsPage() {
  const navigate = route.useNavigate();
  const { draft, liquorBarcode, record, productId: initialProductId } = route.useSearch();
  const [kind, setKind] = useState<RecordKind | "">("");
  const [status, setStatus] = useState<RecordStatus | "">("");
  const [productId, setProductId] = useState(initialProductId ?? "");
  const [selected, setSelected] = useState<string | null>(record?.id ?? null);
  const filters = { kind: kind || undefined, status: status || undefined, productId: productId || undefined };
  const records = useQuery(recordsQuery(filters));
  const products = useQuery(productsQuery);
  const close = () => { void navigate({ search: {}, replace: true }); };
  const creation = draft ?? (liquorBarcode ? "stock-purchase" : undefined);
  return <section className="grid gap-5">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1>Händelser</h1><div className="flex gap-2">
      <Button variant="outline" onClick={() => void navigate({ search: { draft: "count" } })}>Ny inventering</Button>
      <Button onClick={() => void navigate({ search: { draft: "stock-purchase" } })}>Registrera inköp</Button>
    </div></header>
    <div className="flex flex-wrap gap-3">
      <label>Typ <select className="ml-2 rounded border p-2" value={kind} onChange={e => setKind(e.target.value as RecordKind | "")}><option value="">Alla</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Dryck <select className="ml-2 rounded border p-2" value={productId} onChange={e => setProductId(e.target.value)}><option value="">Alla</option>{products.data?.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Status <select className="ml-2 rounded border p-2" value={status} onChange={e => setStatus(e.target.value as RecordStatus | "")}><option value="">Alla</option><option value="saved">Sparad</option><option value="void">Makulerad</option></select></label>
    </div>
    {products.isError && <p role="alert">Det gick inte att läsa dryckerna. <button onClick={() => void products.refetch()}>Försök igen</button></p>}
    {records.isPending && <p role="status">Läser in händelser…</p>}
    {records.isError && <p role="alert">{records.error.message} <button onClick={() => void records.refetch()}>Försök igen</button></p>}
    {records.data?.length === 0 && <p>Inga händelser.</p>}
    <ul className="divide-y rounded-xl border">{records.data?.map(item => <li key={item.id}><button className="w-full p-4 text-left hover:bg-muted" onClick={() => setSelected(item.id)}>
      <span className={item.status === "void" ? "line-through" : ""}>{item.fromReport ? "Inventering från rapport" : labels[item.kind]}</span>{item.status === "void" && " · Makulerad"}
      <span className="block text-sm text-muted-foreground">Gäller {time(item.effectiveAt)} · Sparad {time(item.recordedAt)}</span>
    </button></li>)}</ul>
    {selected && <RecordDetails id={selected} onClose={() => { setSelected(null); if (record) close(); }} />}
    <AppDialog open={Boolean(creation)} onClose={close} wide title={creation === "count" ? "Ny inventering" : "Registrera inköp"}>
      {!products.data && <p role="status">Läser in produktkatalogen…</p>}
      {creation === "count" && products.data && <CountForm catalogue={products.data} onCancel={close} onSave={id => { close(); setSelected(id); }} />}
      {creation === "stock-purchase" && products.data && <StockPurchaseForm catalogue={products.data} initialLiquorBarcode={liquorBarcode} onCancel={close} onSave={id => { close(); setSelected(id); }} />}
    </AppDialog>
  </section>;
}

function RecordDetails({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useQuery(recordQuery(id));
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const mutation = useMutation({ mutationFn: () => voidRecord(id, { reason }), onSuccess: async () => {
    await Promise.all([client.invalidateQueries({ queryKey: ["records"] }), client.invalidateQueries({ queryKey: ["record"] }), refreshInventory(client)]);
    setConfirm(false);
  } });
  const item = detail.data;
  return <AppDialog open onClose={onClose} wide title={item ? (item.fromReport ? "Inventering från rapport" : labels[item.kind]) : "Händelse"}>
    {detail.isPending && <p role="status">Läser in händelsen…</p>}
    {detail.isError && <p role="alert">{detail.error.message} <button onClick={() => void detail.refetch()}>Försök igen</button></p>}
    {item && <div className="grid gap-4">
      <p>Gäller {time(item.effectiveAt)}<br />Sparad {time(item.recordedAt)} av {item.savedBy ?? "Okänd"}</p>
      {item.backdatingReason && <p>Anledning till bakdatering: {item.backdatingReason}</p>}
      {item.note && <p>{item.note}</p>}
      {item.status === "void" && <p>Makulerad {item.voidedAt && time(item.voidedAt)} av {item.voidedBy ?? "Okänd"}<br />Anledning: {item.voidReason}</p>}
      <div><h2>Lagerrörelser</h2>{item.movements.length === 0 ? <p>Inga lagerrörelser.</p> : <ul>{item.movements.map((m, i) => <li key={i}>{m.productName}{m.bottleId ? " (ml)" : ""}: {m.balanceBefore} → {m.balanceAfter} ({m.quantity > 0 ? "+" : ""}{m.quantity})</li>)}</ul>}</div>
      {item.status === "saved" && (confirm ? <form className="grid gap-2" onSubmit={e => { e.preventDefault(); mutation.mutate(); }}>
        <label>Anledning <input className="ml-2 rounded border p-2" required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
        {mutation.isError && <p role="alert">{mutation.error.message}</p>}
        <div className="flex gap-2"><Button type="submit" disabled={mutation.isPending || !reason.trim()}>Bekräfta makulering</Button><Button type="button" variant="outline" onClick={() => setConfirm(false)}>Avbryt</Button></div>
      </form> : <Button onClick={() => setConfirm(true)}>Makulera</Button>)}
    </div>}
  </AppDialog>;
}
