import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isOutsideCorrectionWindow } from "../../../../shared/corrections";
import { maxStockQuantity, type StockCount, type StockCountItem } from "../../../../shared/stock-counts";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { Textarea } from "~/shared/ui/textarea";
import { jsonRequest } from "~/shared/api";
import { formatPrice, readOptionalDecimal } from "../catalogue/format";
import { refreshStock, stockCountRequest } from "./api";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "medium" });

function CountTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

export function CountDetails({ id }: { id: string }) {
  const [editing, setEditing] = useState<string | null>(null);
  const count = useQuery({
    queryKey: ["stock-counts", id],
    queryFn: ({ signal }) => stockCountRequest<StockCount>(`/${id}`, { signal }),
  });
  const locked = count.data && isOutsideCorrectionWindow(count.data.countedAt);

  return (
    <div className="px-3 pb-3 text-sm sm:px-4 sm:pb-4">
      {count.isPending && <p role="status" className="text-muted-foreground">Läser in inventering…</p>}
      {count.isError && <Alert variant="destructive">
        <AlertTitle>{count.error.message}</AlertTitle>
        <Button variant="link" className="w-fit px-0" onClick={() => void count.refetch()}>Försök igen</Button>
      </Alert>}
      {count.data && <>
        <p className="mb-2 text-muted-foreground">Sparad <CountTime value={count.data.savedAt} /></p>
        {locked && <p className="mb-2 text-muted-foreground">Inventeringar som är äldre än 30 dagar kan bara visas.</p>}
        <ul className="divide-y rounded-lg border px-3">
          {count.data.items.map((item) => (
            <li key={item.productId} className="grid gap-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="break-words font-semibold">{item.productName}</h3>
                {!locked && editing === null && <Button type="button" variant="outline" size="sm" onClick={() => setEditing(item.productId)}>
                  Korrigera antal<span className="sr-only"> för {item.productName}</span>
                </Button>}
              </div>
              {item.previousCountedAt && <p className="text-muted-foreground">
                Från <CountTime value={item.previousCountedAt} /> till <CountTime value={count.data.countedAt} />
              </p>}
              <dl className="flex flex-wrap gap-x-6 gap-y-2">
                <div><dt>{item.expectedQuantity === null ? "Ingångslager" : "Räknat"}</dt><dd className="font-semibold tabular-nums">{item.quantity}</dd></div>
                {item.expectedQuantity !== null && <>
                  <div><dt>Förväntat lager</dt><dd className="font-semibold tabular-nums">{item.expectedQuantity}</dd></div>
                  <div><dt>Beräknad försäljning</dt><dd className="font-semibold tabular-nums">{item.inferredSales}</dd></div>
                  {item.stockAdjustment > 0 && <div><dt>Lagerjustering</dt><dd className="font-semibold tabular-nums">+{item.stockAdjustment}</dd></div>}
                </>}
              </dl>
              {(item.openingUnitCostMinor !== null ||
                (item.previousCountedAt === null && item.openingCostCountId === null)) && (
                <p>Inköpspris per enhet {item.openingUnitCostMinor === null ? "okänt" : formatPrice(item.openingUnitCostMinor)}</p>
              )}
              {item.previousCountedAt === null && item.openingCostCountId !== null && item.openingCostCountId !== id && (
                <p className="text-muted-foreground">Inköpspris per enhet registrerat vid en annan inventering.</p>
              )}
              {item.note && <p className="break-words">{item.note}</p>}
              {item.corrections.length > 0 && (
                <details className="text-muted-foreground">
                  <summary className="w-fit cursor-pointer">Korrigeringshistorik ({item.corrections.length})</summary>
                  <ul className="mt-2 grid gap-2 border-l pl-3">
                    {item.corrections.map((correction, index) => (
                      <li key={correction.revision} className="break-words">
                        <p>Korrigerad <CountTime value={correction.correctedAt} />{correction.correctedBy && ` av ${correction.correctedBy}`}</p>
                        <p>Tidigare antal var {correction.previousQuantity}.</p>
                        {correction.previousOpeningUnitCostMinor !==
                          (index === 0 ? item.openingUnitCostMinor : item.corrections[index - 1]?.previousOpeningUnitCostMinor) && (
                          <p>Tidigare inköpspris per enhet var {correction.previousOpeningUnitCostMinor === null
                            ? "okänt" : formatPrice(correction.previousOpeningUnitCostMinor)}.</p>
                        )}
                        {correction.previousNote && <p>Tidigare anteckning: {correction.previousNote}</p>}
                        <p>{correction.reason}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {editing === item.productId && <CorrectionForm id={id} item={item} close={() => setEditing(null)} />}
            </li>
          ))}
        </ul>
      </>}
    </div>
  );
}

function CorrectionForm({ id, item, close }: { id: string; item: StockCountItem; close: () => void }) {
  const queryClient = useQueryClient();
  const [original] = useState(item);
  const save = useMutation({
    mutationFn: (data: FormData) => {
      const cost = data.get("openingUnitCost");
      const amount = typeof cost === "string" ? readOptionalDecimal(cost, "opening unit cost", 2) : null;
      const amountMinor = amount === null ? null : Math.round(amount * 100);
      if (amountMinor !== null && amountMinor > maxStockQuantity) {
        throw new Error("Inköpspris per enhet is too large.");
      }
      return stockCountRequest(`/${id}/items/${original.productId}/corrections`, jsonRequest("POST", {
        quantity: Number(data.get("quantity")),
        note: data.get("note"),
        revision: original.revision,
        reason: data.get("reason"),
        openingUnitCostMinor: cost === null ? undefined : amountMinor,
      }));
    },
    onSuccess: async () => {
      await refreshStock(queryClient);
      close();
    },
  });

  return (
    <form className="rounded-lg bg-muted p-3" onSubmit={(event) => {
      event.preventDefault();
      save.mutate(new FormData(event.currentTarget));
    }}>
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-3">
        <Label className="grid gap-2">
          Korrigerat antal
          <Input name="quantity" className="w-28" type="number" min={0} max={maxStockQuantity} step={1}
            inputMode="numeric" defaultValue={original.quantity} required />
        </Label>
        <Label className="grid gap-2">
          Note (optional)
          <Input name="note" defaultValue={original.note ?? ""} maxLength={1000} />
        </Label>
        {(original.openingCostCountId === id ||
          (original.previousCountedAt === null && original.openingCostCountId === null)) && (
          <Label className="grid gap-2">
            Inköpspris per enhet (SEK, optional)
            <Input name="openingUnitCost" className="w-40" inputMode="decimal"
              defaultValue={original.openingUnitCostMinor === null ? "" : String(original.openingUnitCostMinor / 100)} />
          </Label>
        )}
        <Label className="grid gap-2">
          Orsak till korrigering
          <Textarea name="reason" maxLength={1000} required />
        </Label>
        {save.isError && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Sparar…" : "Spara korrigering"}</Button>
          <Button type="button" variant="outline" onClick={close}>Avbryt</Button>
        </div>
      </fieldset>
    </form>
  );
}
