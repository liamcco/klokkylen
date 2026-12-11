import { Plus, Trash2 } from "lucide-react";
import { useForm, useStore } from "@tanstack/react-form";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ProductList } from "@klokkylen/contracts/catalogue";
import { maxReasonLength, needsBackdatingReason } from "@klokkylen/contracts/ledger";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import {
  wasteReasonLabels, wasteReasons, type WasteReason, type WriteOff, type WriteOffKind, type WriteOffLine,
} from "@klokkylen/contracts/write-offs";
import { ProductPicker } from "~/catalogue/product-picker";
import { bottleLabel, formatCentilitres } from "~/liquor/format";
import { expectedBottlesQuery } from "~/stock-counts/api";
import { localDateTime, readLocalDateTime, validateLocalDateTime } from "~/shared/date-time";
import { decimal, wholeNumber } from "~/shared/form-validation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { DateTimeField } from "~/shared/ui/date-picker";
import { Form } from "~/shared/ui/form";
import { FormInput, FormTextarea } from "~/shared/ui/form-field";
import { Label } from "~/shared/ui/label";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { saveWriteOffOptions } from "./mutations";

type DraftLine = { key: string; productId: string; bottleId: string; quantity: string; note: string };

/** Values to start a form with, such as the ones of a voided record being entered again. */
export type WriteOffPrefill = { reason: WasteReason | ""; note: string; lines: WriteOffLine[] };

export function prefillFrom(writeOff: WriteOff): WriteOffPrefill {
  return {
    reason: writeOff.reason ?? "", note: writeOff.note ?? "",
    lines: writeOff.lines,
  };
}

const newLine = (): DraftLine => ({ key: crypto.randomUUID(), productId: "", bottleId: "", quantity: "1", note: "" });

export function WriteOffForm({ kind, catalogue, prefill, onCancel, onSave }: {
  kind: WriteOffKind;
  catalogue: ProductList;
  prefill?: WriteOffPrefill;
  onCancel: () => void;
  onSave: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [initialTime] = useState(() => new Date());
  const addButton = useRef<HTMLButtonElement>(null);
  const { products } = catalogue;
  const productsById = new Map(products.map((product) => [product.id, product]));
  const save = useMutation(saveWriteOffOptions(queryClient, kind));
  const [defaultValues] = useState(() => ({
    at: localDateTime(initialTime),
    reason: prefill?.reason ?? ("" as WasteReason | ""),
    note: prefill?.note ?? "",
    backdatingReason: "",
    lines: prefill?.lines.length
      ? prefill.lines.map(({ productId, bottleId, quantity, note }): DraftLine => ({
        key: crypto.randomUUID(), productId, bottleId: bottleId ?? "",
        quantity: String(bottleId ? quantity / 10 : quantity), note: note ?? "",
      }))
      : [newLine()],
  }));
  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => {
      const effectiveAt = readLocalDateTime(value.at, "tid", initialTime);
      save.mutate({
        effectiveAt: effectiveAt.toISOString(),
        ...(kind === "waste" && value.reason && { reason: value.reason }),
        note: value.note.trim() || null,
        backdatingReason: needsBackdatingReason(effectiveAt, new Date()) ? value.backdatingReason.trim() || null : null,
        lines: value.lines.map(({ productId, bottleId, quantity, note }) => ({
          productId, note: note.trim() || null,
          ...(bottleId ? { bottleId, amountCl: Number(quantity.trim().replace(",", ".")) } : { quantity: Number(quantity) }),
        })),
      }, { onSuccess: ({ id }) => onSave(id) });
    },
  });
  const { at, lines } = useStore(form.store, (state) => state.values);
  let effectiveAt: Date | undefined;
  try {
    effectiveAt = readLocalDateTime(at, "tid", initialTime);
  } catch {
    // The time field shows its validation message on submit.
  }
  const hasLiquor = lines.some(({ productId }) => productsById.get(productId)?.kind === "liquor");
  const bottles = useQuery({
    ...expectedBottlesQuery(effectiveAt?.toISOString(), "write-off"),
    enabled: hasLiquor && effectiveAt !== undefined,
  });
  const backdated = effectiveAt !== undefined && needsBackdatingReason(effectiveAt, new Date());
  const noun = kind === "waste" ? "svinn" : "representation";

  return <Form submit={() => form.handleSubmit()}>
    <fieldset disabled={save.isPending} className="grid min-w-0 gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="max-w-xs">
          <form.Field name="at" validators={{ onSubmit: ({ value }) => validateLocalDateTime(value, "tid", initialTime) }}>
            {(field) => <DateTimeField field={field} label="Tidpunkt" />}
          </form.Field>
        </div>
        {kind === "waste" && <form.Field name="reason" validators={{ onSubmit: ({ value }) => value ? undefined : "Välj en orsak." }}>
          {(field) => <div className="grid content-start gap-2">
            <Label htmlFor="waste-reason">Orsak</Label>
            <NativeSelect id="waste-reason" className="w-full" value={field.state.value} aria-required
              aria-invalid={field.state.meta.errors.length > 0 || undefined}
              onChange={(event) => field.handleChange(event.target.value as WasteReason | "")}>
              <NativeSelectOption value="">Välj orsak</NativeSelectOption>
              {wasteReasons.map((reason) => <NativeSelectOption key={reason} value={reason}>{wasteReasonLabels[reason]}</NativeSelectOption>)}
            </NativeSelect>
            {field.state.meta.errors.map((error) => <p key={String(error)} className="text-sm text-destructive">{String(error)}</p>)}
          </div>}
        </form.Field>}
        {backdated && <form.Field name="backdatingReason" validators={{ onSubmit: ({ value }) =>
          value.trim() ? undefined : `Ange varför ${noun} registreras mer än 7 dagar i efterhand.`,
        }}>
          {(field) => <FormInput field={field} label="Anledning till sen registrering"
            control={{ className: "h-11", maxLength: maxReasonLength, "aria-required": true }} />}
        </form.Field>}
      </div>

      <fieldset className="min-w-0">
        <legend className="text-lg font-semibold tracking-tight">Drycker</legend>
        <div className="mt-2 grid gap-3">
          {lines.map((line, index) => {
            const isLiquor = productsById.get(line.productId)?.kind === "liquor";
            const choices = bottles.data?.filter(({ productId }) => productId === line.productId) ?? [];
            const selected = choices.find(({ bottleId }) => bottleId === line.bottleId);
            return <fieldset key={line.key} className="grid min-w-0 gap-3 rounded-xl border p-3 sm:p-4">
              <legend className="sr-only">Rad {index + 1}</legend>
              <form.Field name={`lines[${index}].productId`}
                validators={{ onSubmit: ({ value }) => products.some(({ id }) => id === value) ? undefined : "Välj en produkt." }}>
                {(field) => <ProductPicker id={`product-${line.key}`} products={products} field={field}
                  onChange={(product) => {
                    const changedKind = isLiquor !== (product?.kind === "liquor");
                    field.handleChange(product?.id ?? "");
                    form.setFieldValue(`lines[${index}].bottleId`, "");
                    if (changedKind) form.setFieldValue(`lines[${index}].quantity`, product?.kind === "liquor" ? "" : "1");
                  }} />}
              </form.Field>
              {isLiquor && <form.Field name={`lines[${index}].bottleId`} validators={{
                onSubmit: ({ value }) => choices.some(({ bottleId }) => bottleId === value) ? undefined : "Välj en flaska som finns vid tidpunkten.",
              }}>
                {(field) => <div className="grid gap-2">
                  <Label htmlFor={`bottle-${line.key}`}>Flaska</Label>
                  <NativeSelect id={`bottle-${line.key}`} className="w-full" value={field.state.value} aria-required
                    disabled={!effectiveAt || !bottles.isSuccess} aria-invalid={field.state.meta.errors.length > 0 || undefined}
                    onChange={(event) => field.handleChange(event.target.value)}>
                    <NativeSelectOption value="">Välj flaska</NativeSelectOption>
                    {line.bottleId && !selected && <NativeSelectOption value={line.bottleId} disabled>
                      {bottleLabel(line.bottleId)} · saknas vid tidpunkten
                    </NativeSelectOption>}
                    {choices.map((bottle) => <NativeSelectOption key={bottle.bottleId} value={bottle.bottleId}>
                      {bottleLabel(bottle.bottleId)} · {formatCentilitres(bottle.remainingMl)} kvar
                    </NativeSelectOption>)}
                  </NativeSelect>
                  {effectiveAt && bottles.isPending && <p role="status" className="text-sm text-muted-foreground">Hämtar flaskor…</p>}
                  {effectiveAt && bottles.isSuccess && !choices.length && <p className="text-sm text-muted-foreground">Inga flaskor vid tidpunkten.</p>}
                  {bottles.isError && <Button type="button" variant="link" className="w-fit px-0" onClick={() => void bottles.refetch()}>
                    Kunde inte läsa flaskorna. Försök igen
                  </Button>}
                  {field.state.meta.errors.map((error) => <p key={String(error)} className="text-sm text-destructive">{String(error)}</p>)}
                </div>}
              </form.Field>}
              <div className="grid grid-cols-[6rem_minmax(0,1fr)_auto] items-start gap-3">
                <form.Field name={`lines[${index}].quantity`} validators={{ onSubmit: ({ value }) => isLiquor
                  ? decimal(value, { label: "en mängd i cl", places: 1, min: 0.1, max: (selected?.volumeMl ?? maxStockQuantity) / 10, required: true })
                  : wholeNumber(value, 1, maxStockQuantity) }}>
                  {(field) => <FormInput field={field} label={isLiquor ? "Mängd (cl)" : "Antal"}
                    control={{ className: "h-11 tabular-nums", inputMode: isLiquor ? "decimal" : "numeric", "aria-required": true }} />}
                </form.Field>
                <form.Field name={`lines[${index}].note`}>
                  {(field) => <FormInput field={field} label="Radanteckning (valfri)" control={{ className: "h-11", maxLength: 1000 }} />}
                </form.Field>
                <Button type="button" variant="ghost" size="icon" className="mt-6 size-11" aria-label={`Ta bort rad ${index + 1}`}
                  disabled={lines.length === 1}
                  onClick={() => {
                    void form.removeFieldValue("lines", index);
                    requestAnimationFrame(() => addButton.current?.focus());
                  }}>
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </fieldset>;
          })}
          <Button ref={addButton} type="button" variant="outline" className="h-11 w-fit" disabled={lines.length >= 100}
            onClick={() => form.pushFieldValue("lines", newLine())}>
            <Plus aria-hidden="true" /> Lägg till dryck
          </Button>
        </div>
      </fieldset>

      <form.Field name="note">
        {(field) => <FormTextarea field={field} label="Anteckning (valfri)" control={{ maxLength: 1000 }} />}
      </form.Field>

      <div className="dialog-actions">
        {save.error && <Alert variant="destructive" className="w-full"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
        <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Stäng</Button>
        <Button type="submit" className="h-11">{save.isPending ? "Sparar…" : kind === "waste" ? "Spara svinn" : "Spara representation"}</Button>
      </div>
    </fieldset>
  </Form>;
}
