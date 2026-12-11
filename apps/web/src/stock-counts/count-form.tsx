import { useForm, useStore } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Plus, ScanBarcode, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Product, ProductList } from "@klokkylen/contracts/catalogue";
import { maxReasonLength, needsBackdatingReason } from "@klokkylen/contracts/ledger";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { drinkMeasurements } from "~/catalogue/format";
import { ProductScanner } from "~/catalogue/product-scanner";
import { bottleLabel, formatCentilitres } from "~/liquor/format";
import { ApiError } from "~/shared/api";
import { localDateTime, validateLocalDateTime } from "~/shared/date-time";
import { decimal, wholeNumber } from "~/shared/form-validation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { DateTimeField } from "~/shared/ui/date-picker";
import { Form } from "~/shared/ui/form";
import { FormInput, FormTextarea } from "~/shared/ui/form-field";
import { Input } from "~/shared/ui/input";
import { Delta, Row, Rows } from "~/records/detail-ui";
import { amountText } from "~/stock-purchases/receipt-draft";
import { localDeviceStorage } from "~/stock-purchases/purchase-draft";
import { countableBottlesQuery, expectedBottlesQuery, expectedStockQuery } from "./api";
import { BottleCountRow, BottleFill, FoundBottleEntry } from "./bottle-count";
import {
  countedAt, discardStockCountDraft, emptyStockCountDraft, keepStockCountDraft, readStockCountDraft, stockCountBody,
  type CountDraftItem, type StockCountDraft,
} from "./count-draft";
import { bottleReview, countReview } from "./count-review";
import { saveStockCountOptions } from "./mutations";
import { NewCountEntry } from "./new-count-entry";

function signed(value: number) {
  return value > 0 ? `+${value}` : String(value);
}

/**
 * A blind stock count by one person: drinks are counted without expected stock in view, then compared in the Count
 * review, where a full count's Zero check is resolved before saving. The form is kept on this device until saved.
 */
export function CountForm({ catalogue, onCancel, onSave }: {
  catalogue: ProductList;
  onCancel: () => void;
  onSave: (id: string) => void;
}) {
  const formId = useId();
  const queryClient = useQueryClient();
  const [storage] = useState(localDeviceStorage);
  const [restored, setRestored] = useState(() => readStockCountDraft(storage) !== null);
  const [defaultValues] = useState(() => readStockCountDraft(storage) ?? emptyStockCountDraft());
  const pristine = useRef(JSON.stringify(defaultValues));
  const addButton = useRef<HTMLButtonElement>(null);
  const reviewIntent = useRef(false);
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [review, setReview] = useState<{ partial: boolean; at: string | undefined } | null>(null);
  const save = useMutation(saveStockCountOptions(queryClient));
  const drinks = catalogue.products.filter(({ kind }) => kind === "unit");
  const drinksById = new Map(drinks.map((drink) => [drink.id, drink]));
  const liquor = catalogue.products.filter(({ kind, volumeMl }) => kind === "liquor" && volumeMl !== null);
  const liquorById = new Map(liquor.map((product) => [product.id, product]));

  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => {
      if (adding) return;
      const at = countedAt(value)?.toISOString();
      if (!review) {
        setReview({ partial: reviewIntent.current, at });
        save.reset();
        requestAnimationFrame(() => document.getElementById(`${formId}-review`)?.focus());
        return;
      }
      if (cannotSave) return;
      const openingStock = new Set(rows.filter((row) => row.openingStock).map((row) => row.productId));
      save.mutate(stockCountBody(value, review.partial, openingStock), {
        onSuccess: ({ id }) => { discardStockCountDraft(storage); onSave(id); },
        onError: (error) => {
          if (error instanceof ApiError && (error.code === "ZERO_CHECK_REQUIRED" || error.code === "INVALID_INPUT")) {
            void expected.refetch();
            void expectedBottles.refetch();
          }
        },
      });
    },
  });
  const values = useStore(form.store, (state) => state.values);
  const { items, bottles, foundBottles } = values;
  useEffect(() => {
    if (!save.isSuccess && JSON.stringify(values) !== pristine.current) keepStockCountDraft(storage, values);
  }, [save.isSuccess, storage, values]);

  let blindAt: string | undefined;
  let validTime = true;
  try {
    blindAt = countedAt(values)?.toISOString();
  } catch {
    validTime = false;
  }
  const blindBottles = useQuery({ ...countableBottlesQuery(blindAt), enabled: !review && validTime });
  const expected = useQuery({ ...expectedStockQuery(review?.at), enabled: review !== null });
  const expectedBottles = useQuery({ ...expectedBottlesQuery(review?.at), enabled: review !== null });
  const bottleCounts = bottleReview(bottles, expectedBottles.data ?? [], review?.partial ?? true);
  const observed = new Map(bottles.map(({ bottleId, remainingMl }) => [bottleId, remainingMl]));
  const unavailable = bottles.filter(({ bottleId, remainingMl }) =>
    !expectedBottles.data?.some((bottle) => bottle.bottleId === bottleId && remainingMl <= bottle.volumeMl));
  const invalidFound = foundBottles.some(({ productId, remainingMl }) => (liquorById.get(productId)?.volumeMl ?? 0) < remainingMl);
  const observationCount = items.length + bottles.length + foundBottles.length;
  const counted = items.map(({ productId, quantity }) => ({ productId, quantity: Number(quantity) }));
  const { rows, zeroCheck } = countReview(counted, expected.data ?? [], review?.partial ?? true);
  const cannotSave = !expected.isSuccess || !expectedBottles.isSuccess || !observationCount || invalidFound ||
    zeroCheck.length > 0 || bottleCounts.zeroCheck.length > 0 || unavailable.length > 0;

  function observeBottle(bottleId: string, remainingMl: number) {
    form.setFieldValue("bottles", (current) => [
      ...current.filter((bottle) => bottle.bottleId !== bottleId), { bottleId, remainingMl },
    ]);
  }

  function removeBottle(bottleId: string) {
    form.setFieldValue("bottles", (current) => current.filter((bottle) => bottle.bottleId !== bottleId));
  }

  // Opening stock is prefilled with Förvalt inköpspris once the review shows which drinks have no history.
  const prefilled = useRef(new Set<string>());
  useEffect(() => {
    if (!expected.data) return;
    form.state.values.items.forEach((item, index) => {
      const opening = !expected.data.some(({ id, expectedStock }) => id === item.productId && expectedStock !== null);
      const cost = drinksById.get(item.productId)?.purchasePriceMinor;
      if (!opening || item.openingCost || cost == null || prefilled.current.has(item.productId)) return;
      prefilled.current.add(item.productId);
      form.setFieldValue(`items[${index}].openingCost`, amountText(cost));
    });
  });

  const backdated = (() => {
    try {
      const at = countedAt(values);
      return at !== undefined && needsBackdatingReason(at, new Date());
    } catch {
      return false;
    }
  })();

  function clearForm() {
    discardStockCountDraft(storage);
    const empty = emptyStockCountDraft();
    pristine.current = JSON.stringify(empty);
    form.reset(empty);
    setRestored(false);
    setReview(null);
    setAdding(false);
  }

  function addCount(drink: Product, quantity: string) {
    const current = form.state.values.items;
    const index = current.findIndex(({ productId }) => productId === drink.id);
    if (index >= 0) form.setFieldValue(`items[${index}].quantity`, quantity);
    else form.pushFieldValue("items", { productId: drink.id, quantity, note: "", openingCost: "" } satisfies CountDraftItem);
  }

  function closeEntry() {
    setAdding(false);
    requestAnimationFrame(() => addButton.current?.focus());
  }

  const available = drinks.filter(({ id }) => !items.some(({ productId }) => productId === id));
  const timeField = <div className="grid gap-3 sm:grid-cols-2">
    <form.Field name="countedAt" validators={{ onSubmit: ({ value }) =>
      value.trim() ? validateLocalDateTime(value, "inventeringstid") : undefined,
    }}>
      {(field) => field.state.value
        ? <div className="grid max-w-xs gap-1">
          <DateTimeField field={field} label="Räknades" />
          <Button type="button" variant="link" className="w-fit px-0" onClick={() => field.handleChange("")}>Använd tiden när den sparas</Button>
        </div>
        : <div className="grid gap-1 text-sm">
          <p className="font-medium">Räknades</p>
          <p className="text-muted-foreground">När inventeringen sparas.</p>
          <Button type="button" variant="link" className="w-fit px-0" onClick={() => field.handleChange(localDateTime(new Date()))}>
            Ange en tidigare tid
          </Button>
        </div>}
    </form.Field>
    {backdated && <form.Field name="backdatingReason" validators={{ onSubmit: ({ value }) =>
      value.trim() ? undefined : "Ange varför inventeringen registreras mer än 7 dagar i efterhand.",
    }}>
      {(field) => <FormInput field={field} label="Anledning till sen registrering"
        control={{ className: "h-11", maxLength: maxReasonLength, "aria-required": true }} />}
    </form.Field>}
  </div>;

  const countList = <form.Field name="items" mode="array">
    {(itemsField) => itemsField.state.value.length
      ? <ul aria-label="Räknade drycker" className="divide-y border-y">
        {itemsField.state.value.map((item, index) => {
          const drink = drinksById.get(item.productId);
          const name = drink?.name ?? "Okänd dryck";
          return <li key={item.productId}
            className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-start gap-x-2 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_7rem_auto] sm:gap-x-3">
            <div className="pt-1">
              <p className="font-semibold leading-snug wrap-anywhere">{name}</p>
              {drink && <p className="text-xs text-muted-foreground">
                {[drinkMeasurements(drink), !drink.active && "Inaktiv"].filter(Boolean).join(" / ")}
              </p>}
            </div>
            <form.Field name={`items[${index}].quantity`} validators={{ onSubmit: ({ value }) => wholeNumber(value, 0, maxStockQuantity) }}>
              {(field) => <FormInput field={field} label={`Antal för ${name}`} labelClassName="sr-only"
                control={{ className: "h-11 text-right tabular-nums", inputMode: "numeric", "aria-required": true }} />}
            </form.Field>
            <Button type="button" variant="ghost" size="icon" className="size-11 text-muted-foreground"
              aria-label={`Ta bort ${name}`} onClick={() => itemsField.removeValue(index)}><Trash2 aria-hidden="true" /></Button>
            <details className="col-span-full text-sm" open={Boolean(item.note) || undefined}>
              <summary className="w-fit cursor-pointer text-muted-foreground">Anteckning</summary>
              <form.Field name={`items[${index}].note`}>
                {(field) => <FormInput field={field} label={`Anteckning för ${name}`} labelClassName="sr-only"
                  control={{ className: "mt-2 h-11", maxLength: 1000 }} />}
              </form.Field>
            </details>
          </li>;
        })}
      </ul>
      : !adding && <p className="mb-4 rounded-xl border border-dashed bg-muted/20 p-4 text-sm text-muted-foreground">
        {drinks.length ? "Lägg till dryckerna du hittar i kylen och reservlagret." : "Registrera en dryck i produktkatalogen för att börja inventera."}
      </p>}
  </form.Field>;

  const blindLiquor = <details className="group grid gap-2 rounded-xl border bg-card px-3 py-1" open={bottles.length > 0 || undefined}>
    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
      <span className="text-lg font-semibold">Sprit</span>
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        {blindBottles.data ? `${bottles.length} av ${blindBottles.data.length} uppskattade` : "Valfritt"}
        <ChevronDown aria-hidden="true" className="size-4 text-primary transition-transform group-open:rotate-180" />
      </span>
    </summary>
    {validTime && blindBottles.isPending && <p role="status" className="text-sm text-muted-foreground">Hämtar flaskor…</p>}
    {!validTime && <p className="text-sm text-muted-foreground">Ange en giltig inventeringstid för att se flaskorna.</p>}
    {validTime && blindBottles.isError && <Alert variant="destructive"><AlertTitle>{blindBottles.error.message}</AlertTitle>
      <Button type="button" variant="link" onClick={() => void blindBottles.refetch()}>Försök igen</Button>
    </Alert>}
    {validTime && blindBottles.data && (blindBottles.data.length
      ? <ul className="divide-y border-y">
        {blindBottles.data.map((bottle) => <BottleCountRow key={bottle.bottleId} bottle={bottle}
          remainingMl={observed.get(bottle.bottleId)}
          onCount={(ml) => observeBottle(bottle.bottleId, ml)}
          onRemove={observed.has(bottle.bottleId) ? () => removeBottle(bottle.bottleId) : undefined} />)}
      </ul>
      : <p className="text-sm text-muted-foreground">Inga flaskor att uppskatta. Hittade flaskor kan läggas till i granskningen.</p>)}
  </details>;

  const reviewSection = review && <section aria-labelledby={`${formId}-review`} className="grid gap-4">
    <div>
      <h2 id={`${formId}-review`} tabIndex={-1} className="text-lg font-semibold outline-none">
        {review.partial ? "Granska delinventering" : "Granska inventering"}
      </h2>
      <p className="text-sm text-muted-foreground">Jämför med förväntat lager. Räkna om drycker med stora skillnader innan du sparar.</p>
    </div>
    {expected.isPending && <p role="status" className="text-sm text-muted-foreground">Hämtar förväntat lager…</p>}
    {expected.isError && <Alert variant="destructive"><AlertTitle>{expected.error.message}</AlertTitle>
      <Button type="button" variant="link" className="w-fit px-0" onClick={() => void expected.refetch()}>Försök igen</Button>
    </Alert>}
    {expected.isSuccess && <>
      {rows.length > 0 && <Rows>
        {rows.map((row) => {
          const index = items.findIndex(({ productId }) => productId === row.productId);
          const name = drinksById.get(row.productId)?.name ?? "Okänd dryck";
          return <Row key={row.productId}>
            <strong className="min-w-0 wrap-anywhere">{name}</strong>
            <span className="text-right"><span className="text-xs text-muted-foreground">Räknat </span><strong className="text-base tabular-nums">{row.counted}</strong></span>
            <p className="col-span-2 flex flex-wrap items-center gap-x-2 text-muted-foreground tabular-nums">
              {row.expected === null ? "Inget förväntat saldo" : <>Förväntat {row.expected}
                <Delta direction={row.difference ?? 0} className={row.large ? "ring-1 ring-destructive/40" : undefined}>{signed(row.difference ?? 0)}</Delta></>}
            </p>
            {row.large && <p className="col-span-2 text-xs font-medium text-destructive">Stor skillnad – räkna gärna om</p>}
            {row.openingStock && <div className="col-span-2 mt-1 grid gap-1.5 rounded-lg bg-muted/50 p-2.5">
              <p className="text-xs text-muted-foreground">Ingående lager. Ange inköpspris per styck, exklusive pant.</p>
              <form.Field name={`items[${index}].openingCost`} validators={{ onSubmit: ({ value }) =>
                decimal(value, { label: "ett inköpspris", max: 1_000_000 }),
              }}>
                {(field) => <FormInput field={field} label={`Inköpspris per styck för ${name}, exkl. pant`} labelClassName="sr-only"
                  control={{ className: "h-11 bg-card", inputMode: "decimal", placeholder: "0,00 kr" }} />}
              </form.Field>
              {!items[index]?.openingCost.trim() && row.counted > 0 &&
                <p className="text-xs text-muted-foreground">Utan pris värderas lagret till 0 kr och flaggas.</p>}
            </div>}
          </Row>;
        })}
      </Rows>}
      {zeroCheck.length > 0 && <div className="grid gap-2 rounded-xl border bg-muted/30 p-3">
        <h3 className="font-semibold">Nollinventering</h3>
        <p className="text-sm text-muted-foreground">
          Dryckerna har inte räknats. Kontrollera både kylen och reservlagret. Välj Slut eller ange hur många du hittar.
        </p>
        <ul className="divide-y rounded-lg border bg-card px-3">
          {zeroCheck.map((drink) => <ZeroCheckRow key={drink.id} name={drink.name} expectedStock={drink.expectedStock ?? 0}
            onCount={(quantity) => {
              const product = drinksById.get(drink.id);
              if (product) addCount(product, quantity);
            }} />)}
        </ul>
      </div>}
    </>}
    <section className="grid gap-3">
      <h3 className="font-semibold">Sprit</h3>
      {expectedBottles.isPending && <p role="status" className="text-sm text-muted-foreground">Hämtar förväntad fyllnad…</p>}
      {expectedBottles.isError && <Alert variant="destructive"><AlertTitle>{expectedBottles.error.message}</AlertTitle>
        <Button type="button" variant="link" onClick={() => void expectedBottles.refetch()}>Försök igen</Button>
      </Alert>}
      {expectedBottles.isSuccess && <>
        {bottleCounts.rows.length > 0 && <ul className="divide-y border-y text-sm">
          {bottleCounts.rows.map((bottle) => <li className="py-2" key={bottle.bottleId}>
            <p className="font-semibold">{bottle.productName} · {bottleLabel(bottle.bottleId)}</p>
            <p>
              Förväntat <BottleFill remainingMl={bottle.remainingMl} volumeMl={bottle.volumeMl} />
              {" · "}Uppskattat <BottleFill remainingMl={bottle.estimatedMl} volumeMl={bottle.volumeMl} />
              {" · "}Skillnad {bottle.differenceMl > 0 && "+"}{formatCentilitres(bottle.differenceMl)}
            </p>
          </li>)}
        </ul>}
        {unavailable.map(({ bottleId }) => <Alert key={bottleId} variant="destructive">
          <AlertTitle>{bottleLabel(bottleId)} kan inte räknas vid inventeringstiden.</AlertTitle>
          <Button type="button" variant="link" onClick={() => removeBottle(bottleId)}>Ta bort uppskattning</Button>
        </Alert>)}
        {bottleCounts.zeroCheck.length > 0 && <div className="grid gap-2 rounded-xl border bg-muted/30 p-3">
          <h4 className="font-semibold">Nollinventering av sprit</h4>
          <p className="text-sm text-muted-foreground">
            Bekräfta varje flaska som slut eller uppskatta fyllnaden, eller godkänn den förväntade fyllnaden för alla på en gång.
          </p>
          {bottleCounts.zeroCheck.some(({ remainingMl }) => remainingMl > 0) && <Button type="button" variant="outline" className="h-11 w-full sm:w-fit"
            onClick={() => form.setFieldValue("bottles", (current) => {
              const accepted = bottleCounts.zeroCheck.filter(({ remainingMl }) => remainingMl > 0);
              return [...current.filter(({ bottleId }) => !accepted.some((bottle) => bottle.bottleId === bottleId)),
                ...accepted.map(({ bottleId, remainingMl }) => ({ bottleId, remainingMl }))];
            })}>
            Förväntad fyllnad stämmer för alla ({bottleCounts.zeroCheck.filter(({ remainingMl }) => remainingMl > 0).length})
          </Button>}
          <ul className="divide-y rounded-lg border bg-card px-3">
            {bottleCounts.zeroCheck.map((bottle) => <BottleCountRow key={bottle.bottleId} bottle={bottle}
              onCount={(ml) => observeBottle(bottle.bottleId, ml)} />)}
          </ul>
        </div>}
        {foundBottles.length > 0 && <ul className="divide-y border-y text-sm">
          {foundBottles.map(({ key, productId, remainingMl }, index) => {
            const product = liquorById.get(productId);
            const valid = product?.volumeMl && remainingMl <= product.volumeMl;
            return <li key={key} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="font-semibold">{product?.name ?? "Okänd spritprodukt"} · Hittad flaska</p>
                <p>Uppskattat {valid ? <BottleFill remainingMl={remainingMl} volumeMl={product.volumeMl!} /> : formatCentilitres(remainingMl)}</p>
                {!valid && <p className="text-destructive">Kontrollera produktens volym och lägg till flaskan igen.</p>}
              </div>
              <Button type="button" variant="ghost" className="h-11"
                onClick={() => void form.removeFieldValue("foundBottles", index)}>Ta bort flaska</Button>
            </li>;
          })}
        </ul>}
        {liquor.length > 0 && <FoundBottleEntry products={liquor} onAdd={(productId, remainingMl) =>
          void form.pushFieldValue("foundBottles", { key: crypto.randomUUID(), productId, remainingMl })} />}
      </>}
    </section>
  </section>;

  return <>
    {restored && <Alert className="mb-4">
      <AlertTitle>En osparad inventering har återställts från den här enheten.</AlertTitle>
      <Button type="button" variant="link" className="w-fit px-0" onClick={clearForm}>Rensa formuläret</Button>
    </Alert>}
    {!review && <div className="mb-4 grid gap-3">
      <div className="flex flex-wrap gap-2 rounded-xl bg-muted/65 p-2">
        <Button ref={addButton} type="button" className="h-11 flex-1" aria-expanded={adding}
          disabled={!adding && !available.length} onClick={() => adding ? closeEntry() : setAdding(true)}>
          <Plus aria-hidden="true" /> Lägg till dryck
        </Button>
        <Button type="button" variant="outline" className="h-11 flex-1 bg-card" aria-haspopup="dialog"
          disabled={adding || !drinks.length} onClick={() => setScanning(true)}>
          <ScanBarcode aria-hidden="true" /> Skanna
        </Button>
      </div>
      {adding && <NewCountEntry drinks={available} onCancel={closeEntry} onAdd={(drink, quantity) => {
        addCount(drink, quantity);
        closeEntry();
      }} />}
    </div>}
    <Form submit={(event) => {
      const { submitter } = event.nativeEvent as SubmitEvent;
      if (!review) reviewIntent.current = submitter instanceof HTMLButtonElement && submitter.value === "partial";
      return form.handleSubmit();
    }}>
      <fieldset disabled={save.isPending || adding} className="grid min-w-0 gap-4">
        {review ? reviewSection : <>
          {countList}
          {timeField}
          {blindLiquor}
          <form.Field name="note">
            {(field) => <FormTextarea field={field} label="Anteckning (valfri)" control={{ maxLength: 1000 }} />}
          </form.Field>
        </>}
        <div className="dialog-actions">
          {save.error && <Alert variant="destructive" className="w-full"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
          <p role="status" className="mr-auto text-sm text-muted-foreground">
            {observationCount} {observationCount === 1 ? "observation" : "observationer"}
          </p>
          {review
            ? <>
              <Button type="button" variant="outline" className="h-11" onClick={() => { setReview(null); save.reset(); }}>Tillbaka</Button>
              <Button type="submit" className="h-11" disabled={cannotSave}>
                {save.isPending ? "Sparar…" : review.partial ? "Spara delinventering" : "Spara inventering"}
              </Button>
            </>
            : <>
              {!restored && JSON.stringify(values) !== pristine.current &&
                <Button type="button" variant="ghost" className="h-11" onClick={clearForm}>Rensa</Button>}
              <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Stäng</Button>
              <Button type="submit" name="intent" value="partial" variant="outline" className="h-11" disabled={!observationCount && !liquor.length}>
                Granska delinventering
              </Button>
              <Button type="submit" className="h-11" disabled={!observationCount && !liquor.length}>Granska inventering</Button>
            </>}
        </div>
      </fieldset>
    </Form>
    {scanning && <ProductScanner registerKind="unit" accepts={(product) => product.kind === "unit"}
      rejection={() => "Streckkoden hör till sprit. Uppskatta flaskans fyllnad under Sprit i inventeringen."} onDone={() => setScanning(false)}>
      {(drink, close) => <ScannedCountEntry key={drink.id} name={drink.name}
        initial={items.find(({ productId }) => productId === drink.id)?.quantity ?? ""}
        onCancel={close} onSave={(quantity) => { addCount(drink, quantity); close(); }} />}
    </ProductScanner>}
  </>;
}

function ZeroCheckRow({ name, expectedStock, onCount }: { name: string; expectedStock: number; onCount: (quantity: string) => void }) {
  const id = useId();
  const [quantity, setQuantity] = useState("");
  const [error, setError] = useState<string | undefined>();
  return <li className="grid gap-2 py-3">
    <div className="flex items-baseline justify-between gap-3">
      <p className="min-w-0 font-semibold wrap-anywhere">{name}</p>
      <p className="shrink-0 text-xs text-muted-foreground">Förväntat: {expectedStock}</p>
    </div>
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2">
      <Button type="button" variant="outline" className="h-11" aria-label={`Slut för ${name}`} onClick={() => onCount("0")}>Slut</Button>
      <Input id={id} aria-label={`Antal för ${name}`} inputMode="numeric" placeholder="Hittade" className="h-11 text-right tabular-nums"
        aria-invalid={error ? true : undefined} aria-describedby={error ? id + "-error" : undefined}
        value={quantity} onChange={(event) => { setQuantity(event.currentTarget.value); setError(undefined); }} />
      <Button type="button" variant="secondary" className="h-11" onClick={() => {
        const problem = wholeNumber(quantity, 0, maxStockQuantity);
        if (problem) setError(problem);
        else onCount(quantity.trim());
      }}>Ange<span className="sr-only"> antal för {name}</span></Button>
    </div>
    {error && <p id={id + "-error"} className="text-sm text-destructive">{error}</p>}
  </li>;
}

function ScannedCountEntry({ name, initial, onSave, onCancel }: {
  name: string;
  initial: string;
  onSave: (quantity: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [quantity, setQuantity] = useState(initial);
  const [error, setError] = useState<string | undefined>();
  return <Form className="mt-4 grid gap-2" submit={() => {
    const problem = wholeNumber(quantity, 0, maxStockQuantity);
    if (problem) setError(problem);
    else onSave(quantity.trim());
  }}>
    <label htmlFor={id} className="text-sm font-medium">Antal för {name}</label>
    <Input id={id} autoFocus inputMode="numeric" className="h-11 text-right tabular-nums" value={quantity}
      aria-invalid={error ? true : undefined} aria-describedby={error ? id + "-error" : undefined}
      onChange={(event) => { setQuantity(event.currentTarget.value); setError(undefined); }} />
    {error && <p id={id + "-error"} className="text-sm text-destructive">{error}</p>}
    <div className="mt-2 flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Tillbaka</Button>
      <Button type="submit" className="h-11">Spara och fortsätt</Button>
    </div>
  </Form>;
}
