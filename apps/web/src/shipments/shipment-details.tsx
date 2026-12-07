import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ProductList } from "../../../../shared/catalogue";
import { isOutsideCorrectionWindow } from "../../../../shared/corrections";
import { recordedReceiptAmount, shipmentUnits, type Shipment, type ShipmentReceipt } from "../../../../shared/shipments";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { formatPrice } from "../catalogue/format";
import { shipmentRequest } from "./api";
import { ShipmentForm } from "./shipment-form";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "medium" });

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
                {line.unitsPerPack === null ? `${units} stycken` : `${line.quantity} × ${line.unitsPerPack} per förpackning (${units} enheter)`}
                {" · "}{formatPrice(line.netAmountMinor / units)} per styck
                {line.pantMinor !== null && ` · Pant ${formatPrice(line.pantMinor)}`}
              </p>
              {line.note && <p className="break-words">{line.note}</p>}
            </li>
          );
        })}
      </ul>
      <dl className="grid w-fit grid-cols-[1fr_auto] gap-x-5 gap-y-1 tabular-nums">
        <dt>Registrerat belopp</dt><dd>{formatPrice(recorded)}</dd>
        {receipt.receiptTotalMinor !== null && <>
          <dt>Kvittosumma</dt><dd>{formatPrice(receipt.receiptTotalMinor)}</dd>
          <dt>Skillnad mot kvittosumman</dt><dd>{formatPrice(receipt.receiptTotalMinor - recorded)}</dd>
        </>}
      </dl>
      {receipt.receiptNote && <p className="break-words">{receipt.receiptNote}</p>}
    </div>
  );
}

export function ShipmentDetails({ id, catalogue, onSave }: {
  id: string;
  catalogue: ProductList;
  onSave?: (id: string) => void;
}) {
  const [original, setOriginal] = useState<Shipment | null>(null);
  const detail = useQuery({
    queryKey: ["shipments", id],
    queryFn: ({ signal }) => shipmentRequest<Shipment>(`/${id}`, { signal }),
  });
  if (original && onSave) return <ShipmentForm catalogue={catalogue} original={original}
    onCancel={() => setOriginal(null)} onSave={(saved) => { setOriginal(null); onSave(saved); }} />;
  if (detail.isPending) return <p role="status" className="text-muted-foreground">Läser in leverans…</p>;
  if (detail.isError) return <Alert variant="destructive">
    <AlertTitle>{detail.error.message}</AlertTitle>
    <Button variant="link" onClick={() => void detail.refetch()}>Försök igen</Button>
  </Alert>;

  const shipment = detail.data;
  const locked = isOutsideCorrectionWindow(shipment.arrivedAt);
  function nameFor(productId: string) {
    return catalogue.products.find(({ id }) => id === productId)?.name ?? productId;
  }

  return (
    <div className="grid gap-3 px-3 pb-3 text-sm sm:px-4 sm:pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">Sparad <ShipmentTime value={shipment.savedAt} /></p>
        {onSave && (locked
          ? <p className="text-muted-foreground">Leveranser som är äldre än 30 dagar kan bara visas.</p>
          : <Button variant="outline" size="sm" onClick={() => setOriginal(shipment)}>Korrigera leverans</Button>)}
      </div>
      <Receipt receipt={shipment} nameFor={nameFor} />
      <details>
        <summary className="w-fit cursor-pointer font-medium">Leveranshistorik</summary>
        <ul className="mt-2 grid gap-3 border-l pl-3">
          {shipment.audit.map((entry) => (
            <li key={entry.revision} className="grid gap-2">
              <p className="break-words"><strong>{entry.reason}</strong> · <ShipmentTime value={entry.recordedAt} />
                {entry.recordedBy && ` av ${entry.recordedBy}`}
              </p>
              {entry.previousReceipt && <details>
                <summary className="w-fit cursor-pointer">Föregående kvitto</summary>
                <p className="my-2">Ankommen <ShipmentTime value={entry.previousReceipt.arrivedAt} /></p>
                <Receipt receipt={entry.previousReceipt} nameFor={nameFor} />
              </details>}
              {entry.previousInventory.counts.length > 0 && <details>
                <summary className="w-fit cursor-pointer">Föregående inventeringsavstämning</summary>
                <ul className="mt-2 divide-y">
                  {entry.previousInventory.counts.map((count) => (
                    <li key={count.countId + count.productId} className="py-2">
                      <p>{nameFor(count.productId)} · <ShipmentTime value={count.countedAt} /></p>
                      <p className="text-muted-foreground">
                        {count.expectedQuantity === null ? "Ingångslager" : `Förväntat ${count.expectedQuantity} · Beräknad försäljning ${count.inferredSales} · Justering ${count.stockAdjustment}`}
                      </p>
                    </li>
                  ))}
                </ul>
              </details>}
              {entry.previousInventory.values.length > 0 && <details>
                <summary className="w-fit cursor-pointer">Föregående lagervärden</summary>
                <ul className="mt-2 divide-y">
                  {entry.previousInventory.values.map((value) => (
                    <li key={value.at + value.productId} className="py-2">
                      <p>{nameFor(value.productId)} · <ShipmentTime value={value.at} /></p>
                      <p className="text-muted-foreground">
                        {value.quantity} enheter · Inköpsvärde {value.purchaseValueMinor === null ? "okänt" : formatPrice(value.purchaseValueMinor)}
                        {" · "}Försäljningsvärde {value.sellingValueMinor === null ? "okänt" : formatPrice(value.sellingValueMinor)}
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
