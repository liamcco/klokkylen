import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { maxStockQuantity } from "../../../../shared/stock-counts";
import { recordedReceiptAmount, shipmentUnits, type Shipment, type ShipmentLine } from "../../../../shared/shipments";
import type { ProductList } from "../../../../shared/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { Textarea } from "~/shared/ui/textarea";
import { localDateTime, readLocalDateTime } from "~/shared/date-time";
import { jsonRequest } from "~/shared/api";
import { ProductForm } from "../catalogue/product-form";
import { formatPrice } from "../catalogue/format";
import { refreshStock } from "../stock-counts/api";
import { shipmentRequest } from "./api";

type LineDraft = {
  key: string;
  id: string | null;
  productId: string;
  quantity: string;
  packed: boolean;
  unitsPerPack: string;
  net: string;
  pant: string;
  note: string;
};

function amountText(minor: number | null) {
  return minor === null ? "" : (minor / 100).toFixed(2);
}

function draftLine(line?: ShipmentLine): LineDraft {
  return {
    key: crypto.randomUUID(), id: line?.id ?? null, productId: line?.productId ?? "", quantity: String(line?.quantity ?? 1),
    packed: line?.unitsPerPack != null, unitsPerPack: String(line?.unitsPerPack ?? ""),
    net: amountText(line?.netAmountMinor ?? null), pant: amountText(line?.pantMinor ?? null),
    note: line?.note ?? "",
  };
}

function minorAmount(text: string, signed = false) {
  const value = text.trim().replace(",", ".");
  if (!value) return null;
  if (!(signed ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/).test(value)) return NaN;
  return Math.round(Number(value) * 100);
}

export function ShipmentForm({ catalogue, original, onCancel, onSave }: {
  catalogue: ProductList;
  original?: Shipment;
  onCancel: () => void;
  onSave: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [initialArrival] = useState(() => original ? new Date(original.arrivedAt) : new Date());
  const [arrival, setArrival] = useState(() => localDateTime(initialArrival));
  const [lines, setLines] = useState(() => original?.lines.map(draftLine) ?? [draftLine()]);
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const [pantMode, setPantMode] = useState(original?.lines.some((line) => line.pantMinor !== null) ? "line" : "shipment");
  const [pant, setPant] = useState(amountText(original?.pantMinor ?? null));
  const [returned, setReturned] = useState(amountText(original?.returnedPantMinor || null));
  const [total, setTotal] = useState(amountText(original?.receiptTotalMinor ?? null));
  const [receiptNote, setReceiptNote] = useState(original?.receiptNote ?? "");
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");

  function updateLine(key: string, changes: Partial<LineDraft>) {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...changes } : line));
  }

  const liquorIds = new Set(catalogue.products.filter(({ kind }) => kind === "liquor").map(({ id }) => id));
  const hasPantLines = lines.some((line) => !liquorIds.has(line.productId));
  const lineAmounts = lines.map((line) => ({
    id: line.id,
    productId: line.productId, quantity: Number(line.quantity),
    unitsPerPack: line.packed ? Number(line.unitsPerPack) : null,
    netAmountMinor: minorAmount(line.net) ?? NaN,
    pantMinor: pantMode === "line" && !liquorIds.has(line.productId) ? minorAmount(line.pant) : null,
    note: line.note,
  }));
  const amounts = {
    lines: lineAmounts,
    pantMinor: (hasPantLines || original?.pantMinor != null) && pantMode === "shipment" ? minorAmount(pant) : null,
    returnedPantMinor: minorAmount(returned) ?? 0,
  };
  const receiptTotalMinor = minorAmount(total, true);
  const recorded = recordedReceiptAmount(amounts);
  const difference = receiptTotalMinor === null ? null : receiptTotalMinor - recorded;

  const save = useMutation({
    mutationFn: () => {
      const date = readLocalDateTime(arrival, "arrival time", initialArrival);
      if (lineAmounts.some((line) => !Number.isFinite(line.netAmountMinor))) {
        throw new Error("Enter a net amount with up to two decimal places on each line.");
      }
      if (!Number.isFinite(recorded) || (receiptTotalMinor !== null && !Number.isFinite(receiptTotalMinor))) {
        throw new Error("Enter receipt and pant amounts with up to two decimal places.");
      }
      return shipmentRequest<{ id: string }>(original ? `/${original.id}/corrections` : "", jsonRequest("POST", {
        arrivedAt: date.toISOString(), ...amounts, receiptTotalMinor, receiptNote,
        revision: original?.revision, reason,
      }));
    },
    onSuccess: async ({ id }) => {
      await Promise.all([refreshStock(queryClient), queryClient.invalidateQueries({ queryKey: ["shipments"] })]);
      onSave(id);
    },
  });

  const query = search.trim();
  const matching = new Set(catalogue.products
    .filter((product) => product.name.toLowerCase().includes(query.toLowerCase()) || product.barcodes.includes(query))
    .map((product) => product.id));

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="shipment-form-title">
      <h2 id="shipment-form-title" className="text-lg font-semibold">{original ? "Correct shipment" : "New shipment"}</h2>
      <form className="mt-4" hidden={creatingFor !== null} onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}>
        <fieldset disabled={save.isPending} className="grid min-w-0 gap-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Label className="grid gap-2">Arrived at
              <Input type="datetime-local" step={1} required value={arrival} onChange={(event) => setArrival(event.target.value)} />
            </Label>
            {(hasPantLines || original?.pantMinor != null) && <Label className="grid gap-2">Pant charged
              <NativeSelect className="w-full" value={pantMode} onChange={(event) => setPantMode(event.target.value)}>
                <NativeSelectOption value="shipment">Once for the shipment</NativeSelectOption>
                <NativeSelectOption value="line">On each eligible line</NativeSelectOption>
              </NativeSelect>
            </Label>}
          </div>
          <fieldset className="min-w-0">
            <legend className="font-semibold">Receipt lines</legend>
            <Label className="mt-2 grid max-w-sm gap-2">Filter products by name or barcode
              <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
            </Label>
            <div className="mt-3 divide-y border-y">
              {lines.map((line, index) => {
                const units = shipmentUnits(lineAmounts[index]!);
                const net = lineAmounts[index]!.netAmountMinor;
                return (
                  <fieldset key={line.key} className="min-w-0 py-3">
                    <legend className="sr-only">Receipt line {index + 1}</legend>
                    <div className="grid gap-3">
                      <div className="flex flex-wrap items-end gap-2">
                        <Label className="grid min-w-48 flex-1 gap-2">Product
                          <NativeSelect className="w-full" value={line.productId} required
                            onChange={(event) => updateLine(line.key, { productId: event.target.value })}>
                            <NativeSelectOption value="">Choose a product</NativeSelectOption>
                            {catalogue.products.filter((product) => product.id === line.productId || matching.has(product.id))
                              .map((product) => (
                                <NativeSelectOption key={product.id} value={product.id}>
                                  {product.name}{!product.active && " (Inactive)"}
                                </NativeSelectOption>
                              ))}
                          </NativeSelect>
                        </Label>
                        <Button type="button" variant="outline" onClick={() => setCreatingFor(line.key)}>Create product</Button>
                        <Button type="button" variant="ghost" disabled={lines.length === 1}
                          aria-label={`Remove receipt line ${index + 1}`}
                          onClick={() => setLines((current) => current.filter(({ key }) => key !== line.key))}>Remove</Button>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <Label className="grid gap-2">Sold as
                          <NativeSelect className="w-full" value={line.packed ? "packs" : "singles"}
                            onChange={(event) => updateLine(line.key, { packed: event.target.value === "packs" })}>
                            <NativeSelectOption value="singles">Singles</NativeSelectOption>
                            <NativeSelectOption value="packs">Packs</NativeSelectOption>
                          </NativeSelect>
                        </Label>
                        <Label className="grid gap-2">{line.packed ? "Packs" : "Units"}
                          <Input type="number" inputMode="numeric" required min={1} max={maxStockQuantity}
                            value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} />
                        </Label>
                        {line.packed && <Label className="grid gap-2">Units per pack
                          <Input type="number" inputMode="numeric" required min={1} max={maxStockQuantity}
                            value={line.unitsPerPack} onChange={(event) => updateLine(line.key, { unitsPerPack: event.target.value })} />
                        </Label>}
                        <Label className="grid gap-2">Net amount (SEK)
                          <Input inputMode="decimal" required value={line.net}
                            onChange={(event) => updateLine(line.key, { net: event.target.value })} />
                        </Label>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {pantMode === "line" && !liquorIds.has(line.productId) && <Label className="grid gap-2">Pant charged (SEK)
                          <Input inputMode="decimal" value={line.pant}
                            onChange={(event) => updateLine(line.key, { pant: event.target.value })} />
                        </Label>}
                        <Label className="grid gap-2">Line note (optional)
                          <Input maxLength={1000} value={line.note} onChange={(event) => updateLine(line.key, { note: event.target.value })} />
                        </Label>
                      </div>
                      {units > 0 && Number.isFinite(net) && <p className="text-sm text-muted-foreground">
                        {units} {units === 1 ? "unit" : "units"} at {formatPrice(net / units)} per unit
                      </p>}
                    </div>
                  </fieldset>
                );
              })}
            </div>
            <Button type="button" variant="outline" className="mt-3" disabled={lines.length >= 100}
              onClick={() => setLines((current) => [...current, draftLine()])}>Add line</Button>
          </fieldset>
          <fieldset className="grid min-w-0 gap-3">
            <legend className="mb-2 font-semibold">Receipt totals</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {(hasPantLines || original?.pantMinor != null) && pantMode === "shipment" && <Label className="grid gap-2">Pant charged (SEK)
                <Input inputMode="decimal" value={pant} onChange={(event) => setPant(event.target.value)} />
              </Label>}
              <Label className="grid gap-2">Returned-empty credit (SEK)
                <Input inputMode="decimal" value={returned} onChange={(event) => setReturned(event.target.value)} />
              </Label>
              <Label className="grid gap-2">Receipt total (optional, SEK)
                <Input inputMode="decimal" value={total} onChange={(event) => setTotal(event.target.value)} />
              </Label>
            </div>
            {difference !== null && Number.isFinite(difference) && <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-y py-2 text-sm tabular-nums sm:max-w-sm" aria-live="polite">
              <dt>Recorded amount</dt><dd>{formatPrice(recorded)}</dd>
              <dt className="font-semibold">Difference from receipt total</dt><dd className="font-semibold">{formatPrice(difference)}</dd>
            </dl>}
            <Label className="grid gap-2">Receipt note (optional)
              <Textarea maxLength={1000} value={receiptNote} onChange={(event) => setReceiptNote(event.target.value)} />
            </Label>
          </fieldset>
          {original && <Label className="grid gap-2">Correction reason
            <Textarea required maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} />
          </Label>}
          {save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{save.isPending ? "Saving…" : original ? "Save correction" : "Save shipment"}</Button>
            <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
          </div>
        </fieldset>
      </form>
      {creatingFor !== null && (
        <div className="mt-4">
          <h3 className="mb-3 font-semibold">Create product</h3>
          <ProductForm today={catalogue.today} refresh={() => refreshStock(queryClient)}
            onCancel={() => setCreatingFor(null)} onSave={(id) => {
              updateLine(creatingFor, { productId: id });
              setCreatingFor(null);
            }} />
        </div>
      )}
    </section>
  );
}
