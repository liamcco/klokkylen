import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ScanBarcode, Search } from "lucide-react";
import { maxStockQuantity, needsZeroCheck, type SaveStockCountBody, type ZeroCheckDrink } from "@klokkylen/contracts/stock-counts";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { localDateTime, readLocalDateTime } from "~/shared/date-time";
import { DateTimeField } from "~/shared/ui/date-picker";
import { productsQuery } from "~/catalogue/api";
import { drinkMeasurements } from "~/catalogue/format";
import { ProductScanner, ScannedProductActions } from "~/catalogue/product-scanner";
import { DraftRenewal } from "~/auth/draft-renewal";
import { useDraftGuard } from "~/stock-records/use-draft-guard";
import { zeroCheckQuery } from "./api";
import { saveStockCountOptions } from "./mutations";

type CountStep =
  | { kind: "draft" }
  | { kind: "zero-check"; countedAt: string; drinks: ZeroCheckDrink[] }
  | { kind: "saved" };

export function CountForm({ onSave, onCancel }: {
  onSave: (id: string, countedAt: string) => void;
  onCancel: () => void;
}) {
  const formId = useId();
  const { markDirty, markSaved } = useDraftGuard();
  const [openedAt] = useState(() => new Date());
  const [search, setSearch] = useState("");
  const [entered, setEntered] = useState<Record<string, string>>({});
  const [scanning, setScanning] = useState(false);
  const [step, setStep] = useState<CountStep>({ kind: "draft" });
  const [checkingStock, setCheckingStock] = useState(false);
  const [savingPartial, setSavingPartial] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const zeroCheck = step.kind === "zero-check" ? step.drinks : null;
  const queryClient = useQueryClient();
  const catalogue = useQuery(productsQuery);
  const drinks = catalogue.data?.products.filter((product) => product.kind === "unit") ?? [];
  const term = search.trim().toLocaleLowerCase("sv-SE");
  const matches = new Set(drinks
    .filter((drink) => drink.name.toLocaleLowerCase("sv-SE").includes(term) || drink.barcodes.includes(term))
    .map(({ id }) => id));
  const enteredCount = drinks.filter(({ id }) => entered[id]).length;
  const hasUncounted = enteredCount < drinks.length;
  const zeroCheckAnswered = zeroCheck?.filter(({ id }) => entered[id]).length ?? 0;
  const save = useMutation(saveStockCountOptions(queryClient));
  const busy = checkingStock || save.isPending;

  async function submit(data: FormData) {
    if (busy || step.kind === "saved") return;
    setInputError(null);
    save.reset();
    const partial = data.get("intent") === "partial";
    try {
      const countedAt = step.kind === "zero-check"
        ? step.countedAt
        : readLocalDateTime(String(data.get("countedAt")), "tid för inventeringen", openedAt).toISOString();
      if (!partial && step.kind === "draft" && hasUncounted) {
        setCheckingStock(true);
        const stock = await queryClient.fetchQuery(zeroCheckQuery(countedAt));
        const due = stock.filter((drink) => !entered[drink.id] && needsZeroCheck(drink));
        if (due.length) {
          setStep({ kind: "zero-check", countedAt, drinks: due });
          requestAnimationFrame(() => document.getElementById(`${formId}-zero-check`)?.focus());
          return;
        }
      }
      const items: SaveStockCountBody["items"] = Object.entries(entered).flatMap(([id, quantity]) =>
        quantity === "" ? [] : [{ productId: id, quantity: Number(quantity), note: String(data.get(`note-${id}`) ?? "") }],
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

  function setQuantity(id: string, value: string) {
    markDirty();
    setEntered((current) => ({ ...current, [id]: value }));
  }

  if (step.kind === "saved") return null;

  return <>
    <DraftRenewal />
    <form onSubmit={(event) => {
      event.preventDefault();
      void submit(new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter));
    }} onInvalid={(event) => {
      const input = event.target;
      if (input instanceof HTMLInputElement && input.closest("li[hidden]")) {
        event.preventDefault();
        setSearch("");
        requestAnimationFrame(() => input.reportValidity());
      }
    }}>
      <fieldset disabled={busy} className="min-w-0">
        <div hidden={Boolean(zeroCheck)}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
          <DateTimeField name="countedAt" label="Inventerad" defaultValue={localDateTime(openedAt)} onEdit={markDirty} />
          <Label className="grid gap-2">Hitta dryck
            <span className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" className="h-11 pl-9" placeholder="Namn eller streckkod"
                value={search} onChange={(event) => setSearch(event.target.value)} />
            </span>
          </Label>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Räkna dryckerna i kylen och reservlagret. En delinventering sparar bara de antal du har fyllt i. Välj Fortsätt för att gå vidare.</p>
          <Button type="button" variant="outline" className="h-11" aria-haspopup="dialog"
            disabled={!drinks.length} onClick={() => setScanning(true)}>
            <ScanBarcode aria-hidden="true" /> Skanningsläge
          </Button>
        </div>
        {catalogue.isPending && <p role="status" className="mt-4 text-sm text-muted-foreground">Läser in drycker…</p>}
        {catalogue.isError && <Alert variant="destructive" className="mt-4">
          <AlertTitle>{catalogue.error.message}</AlertTitle>
          <Button type="button" variant="link" className="w-fit px-0" onClick={() => void catalogue.refetch()}>Försök igen</Button>
        </Alert>}
        {catalogue.isSuccess && matches.size === 0 && <p role="status" className="mt-4 text-sm text-muted-foreground">
          {drinks.length ? "Inga drycker matchar sökningen." : "Registrera en dryck i produktkatalogen för att börja inventera."}
        </p>}
        <ul className="my-4 divide-y border-y">
          {drinks.map((drink) => {
            const id = `${formId}-${drink.id}`;
            const details = [drinkMeasurements(drink), !drink.active && "Inaktiv"].filter(Boolean).join(" / ");
            return (
              <li key={drink.id} hidden={!matches.has(drink.id)} className="px-2 py-3 data-[counted]:bg-primary/5 sm:px-3"
                data-counted={entered[drink.id] ? "" : undefined}>
                <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_6.5rem]">
                  <div>
                    <p id={`${id}-name`} className="text-sm font-semibold wrap-anywhere">{drink.name}</p>
                    {details && <p className="mt-0.5 text-xs text-muted-foreground">{details}</p>}
                  </div>
                  <div className="grid gap-1">
                    <Label id={`${id}-qty-label`} htmlFor={`${id}-qty`} className="text-xs text-muted-foreground">Antal</Label>
                    <Input id={`${id}-qty`} name={`quantity-${drink.id}`} type="number"
                      className="h-11 tabular-nums" aria-labelledby={`${id}-name ${id}-qty-label`}
                      inputMode="numeric" min={0} max={maxStockQuantity} step={1}
                      readOnly={Boolean(zeroCheck)} value={entered[drink.id] ?? ""}
                      onChange={(event) => setQuantity(drink.id, event.target.value)} />
                  </div>
                </div>
                <details className="mt-1 text-sm">
                  <summary className="w-fit cursor-pointer text-muted-foreground">Anteckning</summary>
                  <Input aria-label={`Anteckning för ${drink.name}`} name={`note-${drink.id}`} onChange={markDirty} className="mt-2 h-11" maxLength={1000} />
                </details>
              </li>
            );
          })}
        </ul>
        </div>
        {zeroCheck && <section aria-labelledby={`${formId}-zero-check`}>
          <h2 id={`${formId}-zero-check`} tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none">Nollinventering</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Kontrollera de här dryckerna i både kylen och reservlagret. Välj Slut om du inte hittar någon, eller ange hur många du hittar.
          </p>
          <ul className="my-4 divide-y border-y">
            {zeroCheck.map((drink) => {
              const id = `${formId}-zero-${drink.id}`;
              const empty = entered[drink.id] === "0";
              return (
                <li key={drink.id} className="px-2 py-3 data-[counted]:bg-primary/5 sm:px-3"
                  data-counted={entered[drink.id] ? "" : undefined}>
                  <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto_6.5rem]">
                    <div className="self-center max-sm:col-span-2">
                      <p id={`${id}-name`} className="text-sm font-semibold wrap-anywhere">{drink.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                        Förväntat lager: {drink.expectedStock}{!drink.active && " / Inaktiv"}
                      </p>
                    </div>
                    <Button type="button" variant={empty ? "default" : "outline"} className="h-11"
                      aria-pressed={empty} aria-describedby={`${id}-name`}
                      onClick={() => setQuantity(drink.id, "0")}>Slut</Button>
                    <div className="grid gap-1">
                      <Label id={`${id}-qty-label`} htmlFor={`${id}-qty`} className="text-xs text-muted-foreground">Antal</Label>
                      <Input id={`${id}-qty`} type="number" className="h-11 tabular-nums"
                        aria-labelledby={`${id}-name ${id}-qty-label`} inputMode="numeric"
                        min={0} max={maxStockQuantity} step={1} required value={entered[drink.id] ?? ""}
                        onChange={(event) => setQuantity(drink.id, event.target.value)} />
                    </div>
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
            ? <Button type="button" variant="outline" className="h-11" onClick={() => setStep({ kind: "draft" })}>Tillbaka</Button>
            : <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Avbryt</Button>}
          <Button type="submit" className="h-11"
            disabled={busy || (zeroCheck ? zeroCheckAnswered < zeroCheck.length : !drinks.length)}>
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
    </form>
    {scanning && <ProductScanner accepts={(product) => product.kind === "unit"}
      rejection={() => "Streckkoden hör till sprit. Sprit inventeras på sidan Sprit."}
      onDone={() => setScanning(false)}>
      {(drink, close) => <form className="mt-4 grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        setQuantity(drink.id, String(new FormData(event.currentTarget).get("quantity")));
        setSearch("");
        close();
      }}>
        <Label htmlFor={`${formId}-scan-qty`}>Antal</Label>
        <Input id={`${formId}-scan-qty`} name="quantity" onChange={markDirty} defaultValue={entered[drink.id] ?? ""}
          type="number" className="h-11 tabular-nums" inputMode="numeric"
          min={0} max={maxStockQuantity} step={1} required />
        <ScannedProductActions />
      </form>}
    </ProductScanner>}
  </>;
}
