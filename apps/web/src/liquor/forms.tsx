import { useState, type FormEvent } from "react";
import { maxLiquorBottlesPerEntry } from "@klokkylen/contracts/liquor";
import { readOptionalDecimal } from "~/catalogue/format";
import { localDateTime, readLocalDateTime } from "~/shared/date-time";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { DateTimeField } from "~/shared/ui/date-picker";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { Textarea } from "~/shared/ui/textarea";
import { useLiquorSave } from "./api";

export function readCost(value: FormDataEntryValue | null) {
  const cost = readOptionalDecimal(String(value ?? ""), "a purchase cost", 2);
  return cost === null ? null : Math.round(cost * 100);
}

export function BottleCostField({ costMinor = null, label = "Inköpspris (SEK)", name = "cost" }: {
  costMinor?: number | null;
  label?: string;
  name?: string;
}) {
  return <Label className="grid gap-2">{label}
    <Input name={name} inputMode="decimal" placeholder="Okänt" defaultValue={costMinor === null ? "" : (costMinor / 100).toFixed(2)} />
  </Label>;
}

export function LiquorStockForm({ id, opening = false, onClose, onSave }: {
  id: string;
  opening?: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  const save = useLiquorSave(`/${id}/${opening ? "opening-stock" : "stock-count"}`, onSave);
  const [opened, setOpened] = useState("0");
  const [unopened, setUnopened] = useState("0");
  const [individual, setIndividual] = useState(false);
  const quantity = Number(opened) + Number(unopened);
  const validQuantities = [opened, unopened].every((value) => /^\d+$/.test(value)) && quantity <= maxLiquorBottlesPerEntry;
  return <form onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    save.mutate(() => ({
      opened: Number(opened), unopened: Number(unopened),
      ...(individual ? { costsMinor: data.getAll("bottleCost").map(readCost) } : { costMinor: readCost(data.get("cost")) }),
    }));
  }}>
    <fieldset disabled={save.isPending} className="grid min-w-0 gap-3">
      <legend className="mb-2 font-medium">{opening ? "Registrera ingångslager" : "Flaskor du hittade"}</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        <Label className="grid gap-2">Öppnade flaskor
          <Input type="number" min={0} max={maxLiquorBottlesPerEntry} required value={opened} onChange={(event) => setOpened(event.target.value)} />
        </Label>
        <Label className="grid gap-2">Oöppnade flaskor
          <Input type="number" min={0} max={maxLiquorBottlesPerEntry} required value={unopened} onChange={(event) => setUnopened(event.target.value)} />
        </Label>
        {!individual && <BottleCostField label="Inköpspris per flaska (SEK)" />}
      </div>
      {validQuantities && quantity > 1 && <Label className="flex w-fit items-center gap-2">
        <input type="checkbox" checked={individual} onChange={(event) => setIndividual(event.target.checked)} />
        Set purchase costs individually
      </Label>}
      {individual && validQuantities && <div className="grid gap-3 sm:grid-cols-2">
        {([
          ["Öppnad", Number(opened)], ["Oöppnad", Number(unopened)],
        ] as const).map(([state, count]) =>
          Array.from({ length: count }, (_, index) => <BottleCostField key={`${state}-${index}`} name="bottleCost"
            label={`${state} bottle ${index + 1} purchase cost (SEK)`} />))}
      </div>}
      <FormActions label={opening ? "Spara ingångslager" : "Spara inventering"} save={save} onClose={onClose}
        disabled={!validQuantities || (!opening && quantity === 0)} />
    </fieldset>
  </form>;
}

export function EmptyingTimeField({ initial }: { initial: Date }) {
  return <DateTimeField name="emptiedAt" label="Tömdes" defaultValue={localDateTime(initial)} />;
}

export function readEmptyingTime(data: FormData, initial: Date) {
  return readLocalDateTime(String(data.get("emptiedAt")), "emptying time", initial).toISOString();
}

export function EmptyForm({ initial, onSubmit, onClose, save }: {
  initial: Date;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  save: SaveState;
}) {
  return <form onSubmit={onSubmit}>
    <fieldset disabled={save.isPending} className="grid gap-3">
      <EmptyingTimeField initial={initial} />
      <FormActions label="Töm flaska" save={save} onClose={onClose} />
    </fieldset>
  </form>;
}

type SaveState = { error: Error | null; isPending: boolean };

export function FormActions({ label, save, onClose, disabled = false }: {
  label: string;
  save: SaveState;
  onClose: () => void;
  disabled?: boolean;
}) {
  return <>
    {save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={disabled}>{save.isPending ? "Sparar…" : label}</Button>
      <Button type="button" variant="outline" onClick={onClose}>Avbryt</Button>
    </div>
  </>;
}

export function CorrectionReason() {
  return <Label className="grid gap-2">Orsak till korrigering
    <Textarea name="reason" required maxLength={1000} />
  </Label>;
}
