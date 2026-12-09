import { useForm, useStore } from "@tanstack/react-form";
import { useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ScanBarcode, Trash2 } from "lucide-react";
import type { Product } from "@klokkylen/contracts/catalogue";
import { maxStockQuantity, needsZeroCheck, type SaveStockCountBody, type ZeroCheckDrink } from "@klokkylen/contracts/stock-counts";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { localDateTime, readLocalDateTime, validateLocalDateTime } from "~/shared/date-time";
import { Form } from "~/shared/ui/form";
import { FormInput } from "~/shared/ui/form-field";
import { wholeNumber } from "~/shared/form-validation";
import { DateTimeField } from "~/shared/ui/date-picker";
import { productsQuery } from "~/catalogue/api";
import { drinkMeasurements } from "~/catalogue/format";
import { ProductScanner } from "~/catalogue/product-scanner";
import { DraftRenewal } from "~/auth/draft-renewal";
import { useDraftGuard } from "~/stock-records/use-draft-guard";
import { NewCountEntry } from "./new-count-entry";
import { zeroCheckQuery } from "./api";
import { saveStockCountOptions } from "./mutations";

type ListedDrink = Pick<Product, "id" | "name" | "active"> & { measurements?: string };

type CountValues = { countedAt: string; quantities: Record<string, string>; notes: Record<string, string> };

type CountStep =
  | { kind: "draft" }
  | { kind: "zero-check"; countedAt: string; drinks: ZeroCheckDrink[] }
  | { kind: "saved" };

export function CountForm({ onSave, onCancel }: {
  onSave: (id: string, countedAt: string) => void;
  onCancel: () => void;
}) {
  const formId = useId();
  const { markDirty, markSaved, discardDialog } = useDraftGuard();
  const [openedAt] = useState(() => new Date());
  const addButton = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const [listedDrinks, setListedDrinks] = useState<ListedDrink[]>([]);
  const [scanning, setScanning] = useState(false);
  const [step, setStep] = useState<CountStep>({ kind: "draft" });
  const [checkingStock, setCheckingStock] = useState(false);
  const [savingPartial, setSavingPartial] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const zeroCheck = step.kind === "zero-check" ? step.drinks : null;
  const queryClient = useQueryClient();
  const catalogue = useQuery(productsQuery);
  const drinks = catalogue.data?.products.filter((product) => product.kind === "unit") ?? [];
  const listedIds = new Set(listedDrinks.map(({ id }) => id));
  const availableDrinks = drinks.filter(({ id }) => !listedIds.has(id));
  const save = useMutation(saveStockCountOptions(queryClient));
  const busy = checkingStock || save.isPending;
  const canCheckStock = drinks.length > 0;
  const form = useForm({
    defaultValues: { countedAt: localDateTime(openedAt), quantities: {}, notes: {} } as CountValues,
    onSubmitMeta: { partial: false },
    listeners: { onChange: markDirty },
    onSubmit: ({ value, meta }) => submit(value, meta.partial),
    onSubmitInvalid: () => setInputError(null),
  });
  const entered = useStore(form.store, (state) => state.values.quantities);
  const enteredCount = listedDrinks.filter(({ id }) => entered[id]?.trim()).length;
  const hasUncounted = drinks.some(({ id }) => !entered[id]?.trim());
  const zeroCheckAnswered = zeroCheck?.filter(({ id }) => entered[id]?.trim()).length ?? 0;

  async function submit({ countedAt: localTime, quantities, notes }: CountValues, partial: boolean) {
    if (busy || adding || step.kind === "saved") return;
    setInputError(null);
    save.reset();
    try {
      const countedAt = step.kind === "zero-check"
        ? step.countedAt
        : readLocalDateTime(localTime, "tid för inventeringen", openedAt).toISOString();
      if (!partial && step.kind === "draft" && hasUncounted) {
        setCheckingStock(true);
        const stock = await queryClient.fetchQuery(zeroCheckQuery(countedAt));
        const due = stock.filter((drink) => !quantities[drink.id]?.trim() && needsZeroCheck(drink));
        if (due.length) {
          setStep({ kind: "zero-check", countedAt, drinks: due });
          requestAnimationFrame(() => document.getElementById(`${formId}-zero-check`)?.focus());
          return;
        }
      }
      const items: SaveStockCountBody["items"] = Object.entries(quantities).flatMap(([id, quantity]) =>
        !quantity.trim() ? [] : [{ productId: id, quantity: Number(quantity), note: notes[id] ?? "" }],
      );
      if (!items.length) throw new Error("Ange ett antal för minst en dryck.");
      setSavingPartial(partial);
      save.mutate({ countedAt, items }, {
        onSuccess: (saved) => {
          markSaved();
          setStep({ kind: "saved" });
          onSave(saved.id, saved.countedAt);
        },
      });
    } catch (error) {
      setInputError(error instanceof Error ? error.message : "Det gick inte att läsa lagret.");
    } finally {
      setCheckingStock(false);
    }
  }

  function closeEntry(addedDrinkId?: string) {
    setAdding(false);
    requestAnimationFrame(() => {
      if (addButton.current && !addButton.current.disabled) addButton.current.focus();
      else if (addedDrinkId) document.getElementById(`${formId}-${addedDrinkId}-qty`)?.focus();
    });
  }

  function recordDrink(drink: Product, quantity: string) {
    markDirty();
    form.setFieldValue(`quantities.${drink.id}`, quantity);
    setListedDrinks((current) => current.some(({ id }) => id === drink.id)
      ? current
      : [...current, { id: drink.id, name: drink.name, active: drink.active, measurements: drinkMeasurements(drink) }]);
  }

  function returnToDraft(checkedDrinks: ZeroCheckDrink[]) {
    const answered = checkedDrinks.filter(({ id }) => entered[id]?.trim());
    setListedDrinks((current) => [...current, ...answered]);
    setStep({ kind: "draft" });
    requestAnimationFrame(() => addButton.current?.focus());
  }

  if (step.kind === "saved") return null;

  return <>
    <DraftRenewal />
    {discardDialog}
    {!zeroCheck && <div className="mb-4 grid gap-3">
      <div className="flex flex-wrap gap-2 rounded-xl bg-muted/65 p-2">
        <Button ref={addButton} type="button" className="h-11 flex-1" aria-expanded={adding}
          disabled={busy || (!adding && availableDrinks.length === 0)}
          onClick={() => adding ? closeEntry() : setAdding(true)}>
          <Plus aria-hidden="true" /> Lägg till dryck
        </Button>
        <Button type="button" variant="outline" className="h-11 flex-1 bg-card" aria-haspopup="dialog"
          disabled={busy || adding || !drinks.length} onClick={() => setScanning(true)}>
          <ScanBarcode aria-hidden="true" /> Skanna
        </Button>
      </div>
      {adding && <NewCountEntry drinks={availableDrinks} onCancel={() => closeEntry()} onAdd={(drink, quantity) => {
        recordDrink(drink, quantity);
        closeEntry(drink.id);
      }} />}
      {catalogue.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in drycker…</p>}
      {catalogue.isError && <Alert variant="destructive">
        <AlertTitle>{catalogue.error.message}</AlertTitle>
        <Button type="button" variant="link" className="w-fit px-0" onClick={() => void catalogue.refetch()}>Försök igen</Button>
      </Alert>}
    </div>}
    <Form submit={(event) => {
      const { submitter } = event.nativeEvent as SubmitEvent;
      return form.handleSubmit({ partial: submitter instanceof HTMLButtonElement && submitter.value === "partial" });
    }}>
      <fieldset disabled={busy || adding} className="min-w-0">
        {!zeroCheck && <>
          {listedDrinks.length > 0 ? <ul aria-label="Räknade drycker" className="divide-y border-y">
            {listedDrinks.map((drink) => {
              const id = `${formId}-${drink.id}`;
              const details = [drink.measurements, !drink.active && "Inaktiv"].filter(Boolean).join(" / ");
              return <li key={drink.id} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-start gap-x-2 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_7rem_auto] sm:gap-x-3">
                <div className="pt-1">
                  <p className="font-semibold leading-snug wrap-anywhere">{drink.name}</p>
                  {details && <p className="mt-0.5 text-xs text-muted-foreground">{details}</p>}
                </div>
                <form.Field name={`quantities.${drink.id}`} defaultValue=""
                  validators={{ onSubmit: ({ value }) => wholeNumber(value, 0, maxStockQuantity) }}>
                  {(field) => <FormInput field={field} id={`${id}-qty`} label="Antal"
                    labelClassName="sr-only" control={{
                      className: "h-11 text-right tabular-nums", "aria-label": `Antal för ${drink.name}`,
                      inputMode: "numeric", "aria-required": true,
                    }} />}
                </form.Field>
                <Button type="button" variant="ghost" size="icon" className="size-11 text-muted-foreground"
                  aria-label={`Ta bort ${drink.name}`} onClick={() => {
                    markDirty();
                    form.setFieldValue(`quantities.${drink.id}`, "");
                    form.setFieldValue(`notes.${drink.id}`, "");
                    setListedDrinks((current) => current.filter(({ id }) => id !== drink.id));
                    requestAnimationFrame(() => addButton.current?.focus());
                  }}>
                  <Trash2 aria-hidden="true" />
                </Button>
                <details className="col-span-full text-sm">
                  <summary className="w-fit cursor-pointer text-muted-foreground">Anteckning</summary>
                  <form.Field name={`notes.${drink.id}`} defaultValue="">
                    {(field) => <FormInput field={field} className="mt-2"
                      control={{ "aria-label": `Anteckning för ${drink.name}`, className: "h-11", maxLength: 1000 }} />}
                  </form.Field>
                </details>
              </li>;
            })}
          </ul> : !adding && catalogue.isSuccess && <p className="rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
            {canCheckStock ? "Lägg till dryckerna du hittar i kylen och reservlagret." : "Registrera en dryck i produktkatalogen för att börja inventera."}
          </p>}
          <div className="my-4 max-w-xs">
            <form.Field name="countedAt" validators={{ onSubmit: ({ value }) => validateLocalDateTime(value, "tid för inventeringen", openedAt) }}>
              {(field) => <DateTimeField field={field} label="Inventerad" />}
            </form.Field>
          </div>
        </>}
        {zeroCheck && <section aria-labelledby={`${formId}-zero-check`}>
          <h2 id={`${formId}-zero-check`} tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none">Nollinventering</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Kontrollera de här dryckerna i både kylen och reservlagret. Välj Slut om du inte hittar någon, eller ange hur många du hittar.
          </p>
          <ul className="my-4 divide-y border-y">
            {zeroCheck.map((drink) => {
              const id = `${formId}-zero-${drink.id}`;
              const empty = entered[drink.id]?.trim() === "0";
              return (
                <li key={drink.id} className="px-2 py-3 data-[counted]:bg-primary/5 sm:px-3"
                  data-counted={entered[drink.id]?.trim() ? "" : undefined}>
                  <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto_6.5rem]">
                    <div className="self-center max-sm:col-span-2">
                      <p id={`${id}-name`} className="text-sm font-semibold wrap-anywhere">{drink.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                        Förväntat lager: {drink.expectedStock}{!drink.active && " / Inaktiv"}
                      </p>
                    </div>
                    <Button type="button" variant={empty ? "default" : "outline"} className="h-11"
                      aria-pressed={empty} aria-describedby={`${id}-name`}
                      onClick={() => form.setFieldValue(`quantities.${drink.id}`, "0")}>Slut</Button>
                    <form.Field name={`quantities.${drink.id}`} defaultValue=""
                      validators={{ onSubmit: ({ value }) => wholeNumber(value, 0, maxStockQuantity) }}>
                      {(field) => <FormInput field={field} id={`${id}-qty`} label="Antal" className="gap-1"
                        labelClassName="text-xs text-muted-foreground" control={{
                          className: "h-11 tabular-nums", "aria-label": `Antal för ${drink.name}`, inputMode: "numeric", "aria-required": true,
                        }} />}
                    </form.Field>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>}
        <div className="dialog-actions">
          {(inputError || save.error) && <Alert variant="destructive" className="w-full">
            <AlertTitle>{inputError ?? save.error?.message}</AlertTitle>
          </Alert>}
          <p role="status" className="mr-auto text-sm text-muted-foreground tabular-nums max-[379px]:w-full">
            {zeroCheck
              ? `${zeroCheckAnswered} av ${zeroCheck.length} kontrollerade`
              : `${enteredCount} ${enteredCount === 1 ? "dryck räknad" : "drycker räknade"}`}
          </p>
          {zeroCheck
            ? <Button type="button" variant="outline" className="h-11" onClick={() => returnToDraft(zeroCheck)}>Tillbaka</Button>
            : <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Avbryt</Button>}
          <Button type="submit" className="h-11"
            disabled={busy || !canCheckStock}>
            {checkingStock ? "Kontrollerar lager…"
              : save.isPending && !savingPartial ? "Sparar…"
              : !zeroCheck && hasUncounted ? "Fortsätt" : "Spara inventering"}
          </Button>
          {!zeroCheck && <Button type="submit" name="intent" value="partial" variant="outline" className="h-11"
            disabled={!enteredCount}>
            {save.isPending && savingPartial ? "Sparar…" : "Spara delinventering"}
          </Button>}
        </div>
      </fieldset>
    </Form>
    {scanning && <ProductScanner accepts={(product) => product.kind === "unit"}
      rejection={() => "Streckkoden hör till sprit. Sprit inventeras på sidan Sprit."}
      onDone={() => setScanning(false)}>
      {(drink, close) => <ScannedCountForm quantity={entered[drink.id] ?? ""} onEdit={markDirty} onCancel={close} onSave={(quantity) => {
        recordDrink(drink, quantity);
        close();
      }} />}
    </ProductScanner>}
  </>;
}

function ScannedCountForm({ quantity, onEdit, onCancel, onSave }: {
  quantity: string;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (quantity: string) => void;
}) {
  const form = useForm({
    defaultValues: { quantity },
    listeners: { onChange: onEdit },
    onSubmit: ({ value }) => onSave(value.quantity),
  });
  return <Form className="mt-4 grid gap-2" submit={() => form.handleSubmit()}>
    <form.Field name="quantity" validators={{ onSubmit: ({ value }) => wholeNumber(value, 0, maxStockQuantity) }}>
      {(field) => <FormInput field={field} label="Antal" control={{ className: "h-11 tabular-nums", inputMode: "numeric",
        "aria-required": true, autoFocus: true }} />}
    </form.Field>
    <div className="mt-2 flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Avbryt</Button>
      <Button type="submit" className="h-11">Spara och fortsätt</Button>
    </div>
  </Form>;
}
