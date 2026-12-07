import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ProductList } from "../../../../shared/catalogue";
import { recordedReceiptAmount, shipmentUnits, type Shipment, type ShipmentReceipt, type ShipmentSummary } from "../../../../shared/shipments";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { catalogueRequest } from "../catalogue/api";
import { formatPrice } from "../catalogue/format";
import { shipmentRequest } from "./api";
import { ShipmentForm } from "./shipment-form";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

function ShipmentTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

function Receipt({ receipt, nameFor }: { receipt: ShipmentReceipt; nameFor: (id: string) => string }) {
  const recorded = recordedReceiptAmount(receipt);
  return (
    <div className="grid gap-2">
      <ul className="divide-y border-y">
        {receipt.lines.map((line, index) => {
          const units = shipmentUnits(line);
          return (
            <li key={index} className="grid gap-1 py-2">
              <div className="flex flex-wrap justify-between gap-x-4"><strong>{nameFor(line.productId)}</strong><span>{formatPrice(line.netAmountMinor)}</span></div>
              <p className="text-muted-foreground">
                {line.unitsPerPack === null ? `${units} singles` : `${line.quantity} × ${line.unitsPerPack} per pack (${units} units)`}
                {" · "}{formatPrice(line.netAmountMinor / units)} per unit
                {line.pantMinor !== null && ` · Pant ${formatPrice(line.pantMinor)}`}
              </p>
              {line.note && <p className="break-words">{line.note}</p>}
            </li>
          );
        })}
      </ul>
      <dl className="grid w-fit grid-cols-[1fr_auto] gap-x-5 gap-y-1 tabular-nums">
        {receipt.pantMinor !== null && <><dt>Shipment pant</dt><dd>{formatPrice(receipt.pantMinor)}</dd></>}
        <dt>Returned-empty credit</dt><dd>{formatPrice(receipt.returnedPantMinor)}</dd>
        <dt>Recorded amount</dt><dd>{formatPrice(recorded)}</dd>
        {receipt.receiptTotalMinor !== null && <>
          <dt>Receipt total</dt><dd>{formatPrice(receipt.receiptTotalMinor)}</dd>
          <dt>Difference from receipt total</dt><dd>{formatPrice(receipt.receiptTotalMinor - recorded)}</dd>
        </>}
      </dl>
      {receipt.receiptNote && <p className="break-words">{receipt.receiptNote}</p>}
    </div>
  );
}

function ShipmentDetails({ id, catalogue, onSave }: {
  id: string;
  catalogue: ProductList;
  onSave: (id: string) => void;
}) {
  const [original, setOriginal] = useState<Shipment | null>(null);
  const detail = useQuery({
    queryKey: ["shipments", id],
    queryFn: ({ signal }) => shipmentRequest<Shipment>(`/${id}`, { signal }),
  });
  if (original) return <ShipmentForm catalogue={catalogue} original={original}
    onCancel={() => setOriginal(null)} onSave={(saved) => { setOriginal(null); onSave(saved); }} />;
  if (detail.isPending) return <p role="status" className="text-muted-foreground">Loading shipment…</p>;
  if (detail.isError) return <Alert variant="destructive">
    <AlertTitle>{detail.error.message}</AlertTitle>
    <Button variant="link" onClick={() => void detail.refetch()}>Retry</Button>
  </Alert>;

  const shipment = detail.data;
  function nameFor(productId: string) {
    return catalogue.products.find(({ id }) => id === productId)?.name ?? productId;
  }

  return (
    <div className="grid gap-3 px-3 pb-3 text-sm sm:px-4 sm:pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">Saved <ShipmentTime value={shipment.savedAt} /></p>
        <Button variant="outline" size="sm" onClick={() => setOriginal(shipment)}>Correct shipment</Button>
      </div>
      <Receipt receipt={shipment} nameFor={nameFor} />
      <details>
        <summary className="w-fit cursor-pointer font-medium">Shipment audit</summary>
        <ul className="mt-2 grid gap-3 border-l pl-3">
          {shipment.audit.map((entry) => (
            <li key={entry.revision} className="grid gap-2">
              <p className="break-words"><strong>{entry.reason}</strong> · <ShipmentTime value={entry.recordedAt} />
                {entry.recordedBy && ` by ${entry.recordedBy}`}
              </p>
              {entry.previousReceipt && <details>
                <summary className="w-fit cursor-pointer">Previous receipt</summary>
                <p className="my-2">Arrived <ShipmentTime value={entry.previousReceipt.arrivedAt} /></p>
                <Receipt receipt={entry.previousReceipt} nameFor={nameFor} />
              </details>}
              {entry.previousInventory.counts.length > 0 && <details>
                <summary className="w-fit cursor-pointer">Previous count reconciliation</summary>
                <ul className="mt-2 divide-y">
                  {entry.previousInventory.counts.map((count) => (
                    <li key={count.countId + count.productId} className="py-2">
                      <p>{nameFor(count.productId)} · <ShipmentTime value={count.countedAt} /></p>
                      <p className="text-muted-foreground">
                        {count.expectedQuantity === null ? "Opening stock" : `Expected ${count.expectedQuantity} · Inferred sales ${count.inferredSales} · Adjustment ${count.stockAdjustment}`}
                      </p>
                    </li>
                  ))}
                </ul>
              </details>}
              {entry.previousInventory.values.length > 0 && <details>
                <summary className="w-fit cursor-pointer">Previous inventory values</summary>
                <ul className="mt-2 divide-y">
                  {entry.previousInventory.values.map((value) => (
                    <li key={value.at + value.productId} className="py-2">
                      <p>{nameFor(value.productId)} · <ShipmentTime value={value.at} /></p>
                      <p className="text-muted-foreground">
                        {value.quantity} units · Purchase value {value.purchaseValueMinor === null ? "unknown" : formatPrice(value.purchaseValueMinor)}
                        {" · "}Selling value {value.sellingValueMinor === null ? "unknown" : formatPrice(value.sellingValueMinor)}
                      </p>
                    </li>
                  ))}
                </ul>
              </details>}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

export function ShipmentPage() {
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const catalogue = useQuery({
    queryKey: ["products"],
    queryFn: ({ signal }) => catalogueRequest<ProductList>("", { signal }),
  });
  const history = useQuery({
    queryKey: ["shipments"],
    queryFn: ({ signal }) => shipmentRequest<ShipmentSummary[]>("", { signal }),
  });

  return (
    <main className="page-shell max-w-[56rem]">
      <header className="mb-6">
        <nav aria-label="Navigation" className="mb-2 flex flex-wrap gap-x-4">
          <Link to="/" className={buttonVariants({ variant: "link", className: "px-0" })}>Klokkylen</Link>
          <Link to="/admin/products" className={buttonVariants({ variant: "link", className: "px-0" })}>Product catalogue</Link>
          <Link to="/admin/stock-counts" className={buttonVariants({ variant: "link", className: "px-0" })}>Stock counts</Link>
          <Link to="/admin/liquor" className={buttonVariants({ variant: "link", className: "px-0" })}>Liquor</Link>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>Shipments</h1>
          <Button disabled={creating || !catalogue.data} onClick={() => { setSelected(null); setCreating(true); }}>New shipment</Button>
        </div>
      </header>
      <div className="grid gap-6">
        {catalogue.isError && <Alert variant="destructive">
          <AlertTitle>{catalogue.error.message}</AlertTitle>
          <Button variant="link" onClick={() => void catalogue.refetch()}>Retry</Button>
        </Alert>}
        {creating && catalogue.data && <ShipmentForm catalogue={catalogue.data}
          onCancel={() => setCreating(false)} onSave={(id) => { setCreating(false); setSelected(id); }} />}
        <section aria-labelledby="shipment-history">
          <h2 id="shipment-history" className="mb-3 text-lg font-semibold">Shipment history</h2>
          {history.isPending && <p role="status" className="text-sm text-muted-foreground">Loading shipments…</p>}
          {history.isError && <Alert variant="destructive">
            <AlertTitle>{history.error.message}</AlertTitle>
            <Button variant="link" onClick={() => void history.refetch()}>Retry</Button>
          </Alert>}
          {history.data?.length === 0 && <p className="text-sm text-muted-foreground">No shipments yet.</p>}
          {!!history.data?.length && <ul className="divide-y rounded-xl border bg-card">
            {history.data.map((shipment) => (
              <li key={shipment.id}>
                <Button type="button" variant="ghost" aria-expanded={selected === shipment.id}
                  className="h-auto w-full justify-start whitespace-normal p-3 text-left sm:p-4"
                  disabled={!catalogue.data || creating}
                  onClick={() => setSelected(selected === shipment.id ? null : shipment.id)}>
                  <ShipmentTime value={shipment.arrivedAt} />
                </Button>
                {selected === shipment.id && catalogue.data && <ShipmentDetails id={shipment.id} catalogue={catalogue.data} onSave={setSelected} />}
              </li>
            ))}
          </ul>}
        </section>
      </div>
    </main>
  );
}
