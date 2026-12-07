import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ProductList } from "../../../../shared/catalogue";
import { maxStockQuantity, type StockCountSummary } from "../../../../shared/stock-counts";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { jsonRequest } from "~/shared/api";
import { catalogueRequest } from "../catalogue/api";
import { drinkMeasurements } from "../catalogue/format";
import { refreshStock, stockCountRequest } from "./api";

function localDateTime(instant: Date) {
  return new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

export function CountForm({ onSave, onCancel }: { onSave: (id: string) => void; onCancel: () => void }) {
  const [openedAt] = useState(() => new Date());
  const defaultCountedAt = localDateTime(openedAt);
  const queryClient = useQueryClient();
  const catalogue = useQuery({
    queryKey: ["products"],
    queryFn: ({ signal }) => catalogueRequest<ProductList>("", { signal }),
  });
  const drinks = catalogue.data?.products.filter((product) => product.kind === "unit") ?? [];
  const save = useMutation({
    mutationFn: (data: FormData) => {
      const items = drinks.flatMap(({ id }) => {
        const quantity = data.get(`quantity-${id}`);
        return quantity === "" || quantity === null ? [] : [{
          productId: id, quantity: Number(quantity), note: data.get(`note-${id}`),
        }];
      });
      if (!items.length) throw new Error("Enter a quantity for at least one drink.");
      const entered = String(data.get("countedAt"));
      const wallTime = entered.length === 16 ? entered + ":00" : entered;
      const time = wallTime === defaultCountedAt ? openedAt : new Date(wallTime);
      if (Number.isNaN(time.valueOf()) || localDateTime(time) !== wallTime) {
        throw new Error("Enter a valid counted-at time in your time zone.");
      }
      return stockCountRequest<StockCountSummary>("", jsonRequest("POST", {
        countedAt: time.toISOString(),
        items,
      }));
    },
    onSuccess: async ({ id }) => {
      await refreshStock(queryClient);
      onSave(id);
    },
  });

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="new-count">
      <h2 id="new-count" className="text-lg font-semibold">New stock count</h2>
      <p className="mt-1 text-sm text-muted-foreground">Leave uncounted drinks blank. Enter 0 if you checked and found none.</p>
      <form className="mt-4" onSubmit={(event) => {
        event.preventDefault();
        save.mutate(new FormData(event.currentTarget));
      }}>
        <fieldset disabled={save.isPending} className="min-w-0">
          <div className="grid max-w-fit gap-2">
            <Label htmlFor="counted-at">Counted at</Label>
            <Input id="counted-at" name="countedAt" type="datetime-local" defaultValue={defaultCountedAt} step={1} required />
          </div>
          {catalogue.isPending && <p role="status" className="mt-4 text-sm text-muted-foreground">Loading drinks…</p>}
          {catalogue.isError && <Alert variant="destructive" className="mt-4">
            <AlertTitle>{catalogue.error.message}</AlertTitle>
            <Button variant="link" className="w-fit px-0" onClick={() => void catalogue.refetch()}>Retry</Button>
          </Alert>}
          {catalogue.isSuccess && !drinks.length && <p className="mt-4 text-sm text-muted-foreground">
            Register a drink in the product catalogue to start counting.
          </p>}
          <ul className="mt-4 divide-y">
            {drinks.map((drink) => {
              const details = [drinkMeasurements(drink), !drink.active && "Inactive"].filter(Boolean).join(" · ");
              return (
                <li key={drink.id} className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)]">
                  <div className="self-center">
                    <p id={`drink-${drink.id}`} className="break-words text-sm font-semibold">{drink.name}</p>
                    {details && <p className="text-xs text-muted-foreground">{details}</p>}
                  </div>
                  <div className="grid gap-2">
                    <Label id={`quantity-label-${drink.id}`} htmlFor={`quantity-${drink.id}`}>Quantity</Label>
                    <Input id={`quantity-${drink.id}`} name={`quantity-${drink.id}`} type="number"
                      aria-labelledby={`drink-${drink.id} quantity-label-${drink.id}`}
                      inputMode="numeric" min={0} max={maxStockQuantity} step={1} />
                  </div>
                  <div className="col-span-full grid gap-2 sm:col-auto">
                    <Label id={`note-label-${drink.id}`} htmlFor={`note-${drink.id}`}>Note (optional)</Label>
                    <Input id={`note-${drink.id}`} name={`note-${drink.id}`} maxLength={1000}
                      aria-labelledby={`drink-${drink.id} note-label-${drink.id}`} />
                  </div>
                </li>
              );
            })}
          </ul>
          {save.isError && <Alert variant="destructive" className="mt-3"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
          <div className="mt-4 flex gap-2">
            <Button type="submit" disabled={!drinks.length || save.isPending}>
              {save.isPending ? "Saving…" : "Save stock count"}
            </Button>
            <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
