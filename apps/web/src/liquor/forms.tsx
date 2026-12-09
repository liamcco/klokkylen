import { useForm, useStore } from "@tanstack/react-form";
import { maxLiquorBottlesPerEntry } from "@klokkylen/contracts/liquor";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { readOptionalDecimal } from "~/catalogue/format";
import { localDateTime, readLocalDateTime, validateLocalDateTime } from "~/shared/date-time";
import { decimal, wholeNumber } from "~/shared/form-validation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { DateTimeField } from "~/shared/ui/date-picker";
import { Form } from "~/shared/ui/form";
import { FormInput, type StringField } from "~/shared/ui/form-field";
import { Label } from "~/shared/ui/label";
import { useLiquorSave } from "./api";

export const bottleCostError = (value: string) => decimal(value, { label: "ett inköpspris", max: maxStockQuantity / 100 });

export function readCost(value: string) {
  const cost = readOptionalDecimal(value, "ett inköpspris", 2);
  return cost === null ? null : Math.round(cost * 100);
}

export function BottleCostField({ field, label = "Inköpspris (SEK)" }: { field: StringField; label?: string }) {
  return <FormInput field={field} label={label} control={{ inputMode: "decimal", placeholder: "Okänt" }} />;
}

export function LiquorStockForm({ id, opening = false, onClose, onSave }: {
  id: string;
  opening?: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  const save = useLiquorSave(`/${id}/${opening ? "opening-stock" : "stock-count"}`, onSave);
  const form = useForm({
    defaultValues: { opened: "0", unopened: "0", individual: false, cost: "", costs: {} as Record<string, string> },
    validators: {
      onSubmit: ({ value }) => {
        const quantity = Number(value.opened) + Number(value.unopened);
        if (quantity > maxLiquorBottlesPerEntry) {
          return { fields: { unopened: `Ange högst ${maxLiquorBottlesPerEntry} flaskor totalt.` } };
        }
        if (!opening && quantity === 0 && value.opened.trim() && value.unopened.trim()) {
          return { fields: { unopened: "Ange minst en flaska du hittade." } };
        }
      },
    },
    onSubmit: ({ value }) => {
      const opened = Number(value.opened);
      const unopened = Number(value.unopened);
      save.mutate(() => ({
        opened, unopened,
        ...(value.individual ? {
          costsMinor: [
            ...Array.from({ length: opened }, (_, index) => readCost(value.costs[`opened-${index}`] ?? "")),
            ...Array.from({ length: unopened }, (_, index) => readCost(value.costs[`unopened-${index}`] ?? "")),
          ],
        } : { costMinor: readCost(value.cost) }),
      }));
    },
  });
  const opened = useStore(form.store, (state) => state.values.opened);
  const unopened = useStore(form.store, (state) => state.values.unopened);
  const individual = useStore(form.store, (state) => state.values.individual);
  const quantity = Number(opened) + Number(unopened);
  const quantityError = (value: string) => wholeNumber(value, 0, maxLiquorBottlesPerEntry);
  const validQuantities = !quantityError(opened) && !quantityError(unopened) && quantity <= maxLiquorBottlesPerEntry;
  const individualBottles = individual && validQuantities ? [
    ...Array.from({ length: Number(opened) }, (_, index) => ({ key: `opened-${index}`, label: `Öppnad flaska ${index + 1}` })),
    ...Array.from({ length: Number(unopened) }, (_, index) => ({ key: `unopened-${index}`, label: `Oöppnad flaska ${index + 1}` })),
  ] : [];

  return <Form submit={() => form.handleSubmit()}>
    <fieldset disabled={save.isPending} className="grid min-w-0 gap-3">
      <legend className="mb-2 font-medium">{opening ? "Registrera ingångslager" : "Flaskor du hittade"}</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {(["opened", "unopened"] as const).map((name) => <form.Field key={name} name={name}
          validators={{ onSubmit: ({ value }) => quantityError(value) }}>
          {(field) => <FormInput field={field} label={name === "opened" ? "Öppnade flaskor" : "Oöppnade flaskor"}
            control={{ inputMode: "numeric", "aria-required": true }} />}
        </form.Field>)}
        {!individual && <form.Field name="cost" validators={{ onSubmit: ({ value }) => bottleCostError(value) }}>
          {(field) => <BottleCostField field={field} label="Inköpspris per flaska (SEK)" />}
        </form.Field>}
      </div>
      {validQuantities && quantity > 1 && <form.Field name="individual">
        {(field) => <Label className="flex w-fit items-center gap-2">
          <input type="checkbox" checked={field.state.value} onChange={(event) => field.handleChange(event.target.checked)} />
          Ange inköpspris per flaska
        </Label>}
      </form.Field>}
      {individualBottles.length > 0 && <div className="grid gap-3 sm:grid-cols-2">
        {individualBottles.map(({ key, label }) => <form.Field key={key} name={`costs.${key}`} defaultValue=""
          validators={{ onSubmit: ({ value }) => bottleCostError(value) }}>
          {(field) => <BottleCostField field={field} label={`${label}, inköpspris (SEK)`} />}
        </form.Field>)}
      </div>}
      <FormActions label={opening ? "Spara ingångslager" : "Spara inventering"} save={save} onClose={onClose} />
    </fieldset>
  </Form>;
}

export function readEmptyingTime(value: string, initial: Date) {
  return readLocalDateTime(value, "tömningstid", initial).toISOString();
}

export function EmptyForm({ initial, onSubmit, onClose, save }: {
  initial: Date;
  onSubmit: (emptiedAt: string) => void;
  onClose: () => void;
  save: SaveState;
}) {
  const form = useForm({
    defaultValues: { emptiedAt: localDateTime(initial) },
    onSubmit: ({ value }) => onSubmit(readEmptyingTime(value.emptiedAt, initial)),
  });

  return <Form submit={() => form.handleSubmit()}>
    <fieldset disabled={save.isPending} className="grid gap-3">
      <form.Field name="emptiedAt" validators={{ onSubmit: ({ value }) => validateLocalDateTime(value, "tömningstid", initial) }}>
        {(field) => <DateTimeField field={field} label="Tömdes" />}
      </form.Field>
      <FormActions label="Töm flaska" save={save} onClose={onClose} />
    </fieldset>
  </Form>;
}

type SaveState = { error: Error | null; isPending: boolean };

export function FormActions({ label, save, onClose }: { label: string; save: SaveState; onClose: () => void }) {
  return <>
    {save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit">{save.isPending ? "Sparar…" : label}</Button>
      <Button type="button" variant="outline" onClick={onClose}>Avbryt</Button>
    </div>
  </>;
}
