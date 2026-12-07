import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { maxStockQuantity, type StockCount, type StockCountItem, type StockCountSummary } from "../../../../shared/stock-counts";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { Textarea } from "~/shared/ui/textarea";
import { jsonRequest } from "~/shared/api";
import { formatPrice, readOptionalDecimal } from "../catalogue/format";
import { refreshStock, stockCountRequest } from "./api";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

function CountTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

export function CountHistory({ selected, select }: { selected: string | null; select: (id: string | null) => void }) {
  const history = useQuery({
    queryKey: ["stock-counts"],
    queryFn: ({ signal }) => stockCountRequest<StockCountSummary[]>("", { signal }),
  });

  return (
    <section aria-labelledby="count-history">
      <h2 id="count-history" className="mb-3 text-lg font-semibold">Count history</h2>
      {history.isPending && <p role="status" className="text-sm text-muted-foreground">Loading stock counts…</p>}
      {history.isError && <Alert variant="destructive">
        <AlertTitle>{history.error.message}</AlertTitle>
        <Button variant="link" className="w-fit px-0" onClick={() => void history.refetch()}>Retry</Button>
      </Alert>}
      {history.data?.length === 0 && <p className="text-sm text-muted-foreground">No stock counts yet.</p>}
      {history.data && history.data.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card">
          {history.data.map((count) => (
            <li key={count.id}>
              <Button type="button" variant="ghost" aria-expanded={selected === count.id}
                className="h-auto w-full justify-start p-3 text-left whitespace-normal sm:p-4"
                onClick={() => select(selected === count.id ? null : count.id)}>
                <CountTime value={count.countedAt} />
              </Button>
              {selected === count.id && <CountDetails id={count.id} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CountDetails({ id }: { id: string }) {
  const [editing, setEditing] = useState<string | null>(null);
  const count = useQuery({
    queryKey: ["stock-counts", id],
    queryFn: ({ signal }) => stockCountRequest<StockCount>(`/${id}`, { signal }),
  });

  return (
    <div className="px-3 pb-3 text-sm sm:px-4 sm:pb-4">
      {count.isPending && <p role="status" className="text-muted-foreground">Loading count…</p>}
      {count.isError && <Alert variant="destructive">
        <AlertTitle>{count.error.message}</AlertTitle>
        <Button variant="link" className="w-fit px-0" onClick={() => void count.refetch()}>Retry</Button>
      </Alert>}
      {count.data && <>
        <p className="mb-2 text-muted-foreground">Saved <CountTime value={count.data.savedAt} /></p>
        <ul className="divide-y rounded-lg border px-3">
          {count.data.items.map((item) => (
            <li key={item.productId} className="grid gap-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="break-words font-semibold">{item.productName}</h3>
                {editing === null && <Button type="button" variant="outline" size="sm" onClick={() => setEditing(item.productId)}>
                  Correct count<span className="sr-only"> for {item.productName}</span>
                </Button>}
              </div>
              {item.previousCountedAt && <p className="text-muted-foreground">
                From <CountTime value={item.previousCountedAt} /> to <CountTime value={count.data.countedAt} />
              </p>}
              <dl className="flex flex-wrap gap-x-6 gap-y-2">
                <div><dt>{item.expectedQuantity === null ? "Opening stock" : "Counted"}</dt><dd className="font-semibold tabular-nums">{item.quantity}</dd></div>
                {item.expectedQuantity !== null && <>
                  <div><dt>Expected stock</dt><dd className="font-semibold tabular-nums">{item.expectedQuantity}</dd></div>
                  <div><dt>Inferred sales</dt><dd className="font-semibold tabular-nums">{item.inferredSales}</dd></div>
                  {item.stockAdjustment > 0 && <div><dt>Stock adjustment</dt><dd className="font-semibold tabular-nums">+{item.stockAdjustment}</dd></div>}
                </>}
              </dl>
              {(item.openingUnitCostMinor !== null ||
                (item.previousCountedAt === null && item.openingCostCountId === null)) && (
                <p>Opening unit cost {item.openingUnitCostMinor === null ? "unknown" : formatPrice(item.openingUnitCostMinor)}</p>
              )}
              {item.previousCountedAt === null && item.openingCostCountId !== null && item.openingCostCountId !== id && (
                <p className="text-muted-foreground">Opening unit cost recorded on another stock count.</p>
              )}
              {item.note && <p className="break-words">{item.note}</p>}
              {item.corrections.length > 0 && (
                <details className="text-muted-foreground">
                  <summary className="w-fit cursor-pointer">Correction history ({item.corrections.length})</summary>
                  <ul className="mt-2 grid gap-2 border-l pl-3">
                    {item.corrections.map((correction, index) => (
                      <li key={correction.revision} className="break-words">
                        <p>Corrected <CountTime value={correction.correctedAt} />{correction.correctedBy && ` by ${correction.correctedBy}`}</p>
                        <p>Previous quantity was {correction.previousQuantity}.</p>
                        {correction.previousOpeningUnitCostMinor !==
                          (index === 0 ? item.openingUnitCostMinor : item.corrections[index - 1]?.previousOpeningUnitCostMinor) && (
                          <p>Previous opening unit cost was {correction.previousOpeningUnitCostMinor === null
                            ? "unknown" : formatPrice(correction.previousOpeningUnitCostMinor)}.</p>
                        )}
                        {correction.previousNote && <p>Previous note was {correction.previousNote}</p>}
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
        throw new Error("Opening unit cost is too large.");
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
          Corrected quantity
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
            Opening unit cost (SEK, optional)
            <Input name="openingUnitCost" className="w-40" inputMode="decimal"
              defaultValue={original.openingUnitCostMinor === null ? "" : String(original.openingUnitCostMinor / 100)} />
          </Label>
        )}
        <Label className="grid gap-2">
          Correction reason
          <Textarea name="reason" maxLength={1000} required />
        </Label>
        {save.isError && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save correction"}</Button>
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        </div>
      </fieldset>
    </form>
  );
}
