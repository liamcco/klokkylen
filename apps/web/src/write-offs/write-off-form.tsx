import { Plus, Trash2 } from "lucide-react";
import { useForm, useStore } from "@tanstack/react-form";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ProductList } from "@klokkylen/contracts/catalogue";
import { maxReasonLength, needsBackdatingReason } from "@klokkylen/contracts/ledger";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import {
  isWriteOffProduct, wasteReasonLabels, wasteReasons, type WasteReason, type WriteOff, type WriteOffKind,
} from "@klokkylen/contracts/write-offs";
import { ProductPicker } from "~/catalogue/product-picker";
import { localDateTime, readLocalDateTime, validateLocalDateTime } from "~/shared/date-time";
import { wholeNumber } from "~/shared/form-validation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { DateTimeField } from "~/shared/ui/date-picker";
import { Form } from "~/shared/ui/form";
import { FormInput, FormTextarea } from "~/shared/ui/form-field";
import { Label } from "~/shared/ui/label";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { saveWriteOffOptions } from "./mutations";

type DraftLine = { key: string; productId: string; quantity: string; note: string };

/** Values to start a form with, such as the ones of a voided record being entered again. */
export type WriteOffPrefill = { reason: WasteReason | ""; note: string; lines: { productId: string; quantity: number; note: string | null }[] };

export function prefillFrom(writeOff: WriteOff): WriteOffPrefill {
  return {
    reason: writeOff.reason ?? "", note: writeOff.note ?? "",
    lines: writeOff.lines.map(({ productId, quantity, note }) => ({ productId, quantity, note })),
  };
}

const newLine = (): DraftLine => ({ key: crypto.randomUUID(), productId: "", quantity: "1", note: "" });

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
  const products = catalogue.products.filter(isWriteOffProduct);
  const save = useMutation(saveWriteOffOptions(queryClient, kind));
  const form = useForm({
    defaultValues: {
      at: localDateTime(initialTime),
      reason: prefill?.reason ?? ("" as WasteReason | ""),
      note: prefill?.note ?? "",
      backdatingReason: "",
      lines: prefill?.lines.length
        ? prefill.lines.map(({ productId, quantity, note }): DraftLine => ({ key: crypto.randomUUID(), productId, quantity: String(quantity), note: note ?? "" }))
        : [newLine()],
    },
    onSubmit: ({ value }) => {
      const effectiveAt = readLocalDateTime(value.at, "tid", initialTime);
      save.mutate({
        effectiveAt: effectiveAt.toISOString(),
        ...(kind === "waste" && value.reason && { reason: value.reason }),
        note: value.note.trim() || null,
        backdatingReason: needsBackdatingReason(effectiveAt, new Date()) ? value.backdatingReason.trim() || null : null,
        lines: value.lines.map(({ productId, quantity, note }) => ({ productId, quantity: Number(quantity), note: note.trim() || null })),
      }, { onSuccess: ({ id }) => onSave(id) });
    },
  });
  const { at, lines } = useStore(form.store, (state) => state.values);
  const backdated = (() => {
    try {
      return needsBackdatingReason(readLocalDateTime(at, "tid", initialTime), new Date());
    } catch {
      return false;
    }
  })();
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
          {lines.map((line, index) => (
            <fieldset key={line.key} className="grid min-w-0 gap-3 rounded-xl border p-3 sm:p-4">
              <legend className="sr-only">Rad {index + 1}</legend>
              <form.Field name={`lines[${index}].productId`}
                validators={{ onSubmit: ({ value }) => products.some(({ id }) => id === value) ? undefined : "Välj en produkt." }}>
                {(field) => <ProductPicker id={`product-${line.key}`} products={products} field={field}
                  onChange={(product) => field.handleChange(product?.id ?? "")} />}
              </form.Field>
              <div className="grid grid-cols-[6rem_minmax(0,1fr)_auto] items-start gap-3">
                <form.Field name={`lines[${index}].quantity`} validators={{ onSubmit: ({ value }) => wholeNumber(value, 1, maxStockQuantity) }}>
                  {(field) => <FormInput field={field} label="Antal"
                    control={{ className: "h-11 tabular-nums", inputMode: "numeric", "aria-required": true }} />}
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
            </fieldset>
          ))}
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
