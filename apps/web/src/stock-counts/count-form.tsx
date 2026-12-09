import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ScanBarcode, Trash2 } from "lucide-react";
import type { Product } from "@klokkylen/contracts/catalogue";
import type { StockCountDraft, StockCountDraftItem, StockCountDraftReview } from "@klokkylen/contracts/stock-counts";
import { DraftRenewal } from "~/auth/draft-renewal";
import { productsQuery } from "~/catalogue/api";
import { drinkMeasurements } from "~/catalogue/format";
import { ProductScanner } from "~/catalogue/product-scanner";
import { refreshInventory } from "~/inventory/cache";
import { ApiError } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Form } from "~/shared/ui/form";
import { AppDialog } from "~/shared/ui/dialog";
import { Input } from "~/shared/ui/input";
import { useDraftGuard } from "~/stock-records/use-draft-guard";
import { finishStockCountDraft, reviewStockCountDraft, stockCountDraftQuery, stockCountEditorQuery } from "./api";
import { NewCountEntry } from "./new-count-entry";
import { useCountDraft } from "./use-count-draft";

const relativeTime = new Intl.RelativeTimeFormat("sv", { numeric: "auto", style: "short" });

function RowActivity({ row }: { row: StockCountDraftItem }) {
  const counted = row.quantity !== null;
  const name = (counted ? row.countedBy : row.changedBy) ?? "En admin";
  const time = (counted ? row.countedAt : row.changedAt) ?? row.changedAt;
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(time)) / 1000));
  const elapsed = seconds < 60 ? relativeTime.format(-seconds, "second") : relativeTime.format(-Math.floor(seconds / 60), "minute");
  return <p className="text-xs text-muted-foreground">
    {counted ? `${name} angav ${row.quantity} ${elapsed}` : `${name} lade till drycken ${elapsed}. Antal saknas.`}
  </p>;
}

export function CountForm({ id, editorId, onSave, onCancel, onDiscard }: {
  id: string;
  editorId: string;
  onSave: (id: string) => void;
  onCancel: () => void;
  onDiscard: () => void;
}) {
  const formId = useId();
  const guard = useDraftGuard();
  const addButton = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [review, setReview] = useState<(StockCountDraftReview & { partial: boolean }) | null>(null);
  const reviewedRevision = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<"finish" | "partial" | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const catalogue = useQuery(productsQuery);
  const { draft, pending, edit, stage, persist, flush, clear } = useCountDraft(id, editorId, (previous, next) => {
    if (reviewedRevision.current === previous && next === previous + 1) reviewedRevision.current = next;
  });
  const drinks = catalogue.data?.products.filter(({ kind }) => kind === "unit") ?? [];
  const rows = draft.data?.state === "active" ? draft.data.items : [];
  const byId = new Map(rows.map((row) => [row.productId, row]));
  const listed = rows.flatMap((row) => {
    const drink = drinks.find(({ id }) => id === row.productId);
    return drink ? [{ drink, row }] : [];
  });
  const available = drinks.filter(({ id }) => !byId.has(id));
  const enteredCount = listed.filter(({ row }) => (pending[row.productId]?.quantity ?? row.quantity?.toString())?.trim()).length;
  const closed = draft.data?.state === "finished" || draft.data?.state === "expired" ||
    (draft.error instanceof ApiError && (draft.error.code === "DRAFT_CLOSED" || draft.error.code === "DRAFT_EXPIRED"));

  useEffect(() => {
    if (Object.keys(pending).length) guard.markDirty();
    else guard.markSaved();
  }, [pending, guard]);

  function showError(error: unknown) {
    setInputError(error instanceof Error ? error.message : "Det gick inte att spara ändringen.");
  }

  function saveRow(productId: string, replace?: { revision: number | null }) {
    return persist(productId, replace).catch(showError);
  }

  async function submit(partial: boolean) {
    if (busy || adding) return;
    setBusy(true);
    setInputError(null);
    try {
      const editorQuery = stockCountEditorQuery(id, editorId);
      await flush();
      const current = queryClient.getQueryData(editorQuery.queryKey);
      const next = await reviewStockCountDraft(id, editorId, partial);
      const visibleRevision = reviewedRevision.current ?? (current?.state === "active" ? current.revision : null);
      const differentDraft = next.revision !== visibleRevision;
      const unconfirmedPurchases = next.purchaseProducts.length > 0 &&
        (!review || review.partial !== partial || review.purchaseToken !== next.purchaseToken);
      if (differentDraft || next.zeroCheck.length || unconfirmedPurchases) {
        if (differentDraft) {
          setInputError("Inventeringen har ändrats. Kontrollera de senaste uppgifterna innan du sparar.");
          void draft.refetch();
        }
        reviewedRevision.current = next.revision;
        setReview({ ...next, partial });
        requestAnimationFrame(() => document.getElementById(`${formId}-review`)?.focus());
        return;
      }
      const saved = await finishStockCountDraft(id, editorId, partial, next);
      guard.markSaved();
      await queryClient.cancelQueries({ queryKey: stockCountDraftQuery.queryKey });
      const finished: StockCountDraft = {
        id, openedAt: current?.openedAt ?? saved.savedAt, state: "finished", countId: saved.id,
        undoUntil: new Date(Date.parse(saved.savedAt) + 120_000).toISOString(),
      };
      queryClient.setQueryData(stockCountDraftQuery.queryKey, finished);
      void refreshInventory(queryClient);
      void queryClient.invalidateQueries({ queryKey: stockCountDraftQuery.queryKey, exact: true });
      onSave(saved.id);
    } catch (error) {
      showError(error);
      if (error instanceof ApiError && ["DRAFT_CHANGED", "DRAFT_REVIEW_REQUIRED", "DRAFT_CLOSED"].includes(error.code ?? "")) {
        void draft.refetch();
      }
    } finally {
      setBusy(false);
    }
  }

  if (closed) {
    const countId = draft.data?.state === "finished" ? draft.data.countId : null;
    return <>
    {guard.discardDialog}
    <p role="status">{draft.data?.state === "expired" ? "Utkastet har gått ut." : "Inventeringen är avslutad."}</p>
    {Object.keys(pending).length > 0 && <div className="mt-4">
      <p className="font-semibold">Dina osparade ändringar</p>
      <ul className="mt-2 divide-y rounded-lg border">
        {Object.entries(pending).map(([productId, value]) => <li key={productId} className="grid gap-2 p-3">
          <span>{drinks.find((drink) => drink.id === productId)?.name ?? "Dryck"}</span>
          <Input readOnly value={value.quantity} aria-label="Osparat antal" />
          {value.note && <Input readOnly value={value.note} aria-label="Osparad anteckning" />}
        </li>)}
      </ul>
    </div>}
    <div className="dialog-actions">
      {countId && <Button type="button" onClick={() => onSave(countId)}>Visa inventering</Button>}
      <Button type="button" variant="outline" onClick={onCancel}>Stäng</Button>
    </div>
    </>;
  }

  if (!draft.data) return draft.error ? <Alert variant="destructive">
    <AlertTitle>{draft.error.message}</AlertTitle>
    <Button type="button" variant="link" onClick={() => void draft.refetch()}>Försök igen</Button>
  </Alert> : <p role="status">Öppnar inventeringen…</p>;

  function quantityInput(productId: string, name: string, autoFocus = false) {
    const row = byId.get(productId);
    return <Input id={`${formId}-${productId}-qty`} aria-label={`Antal för ${name}`} inputMode="numeric"
      className="h-11 text-right tabular-nums" autoFocus={autoFocus}
      value={pending[productId]?.quantity ?? row?.quantity?.toString() ?? ""}
      onChange={(event) => stage(productId, "quantity", event.currentTarget.value, row)}
      onBlur={() => { if (!autoFocus && !pending[productId]?.conflict) void saveRow(productId); }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !autoFocus) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }} />;
  }

  function conflictActions(productId: string) {
    if (!pending[productId]?.conflict) return null;
    const row = byId.get(productId);
    return <div className="col-span-full grid gap-1 rounded-lg border p-2">
      <p className="text-sm">{row?.quantity == null ? "Drycken har inget sparat antal." : `Sparat antal: ${row.quantity}`}</p>
      {row && <RowActivity row={row} />}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => { clear(productId); setInputError(null); }}>Behåll sparat antal</Button>
        <Button type="button" size="sm" onClick={() => void saveRow(productId, { revision: row?.revision ?? null })}>Ersätt med mitt antal</Button>
      </div>
    </div>;
  }

  return <>
    <DraftRenewal />
    {guard.discardDialog}
    {!review && <div className="mb-4 grid gap-3">
      <div className="flex flex-wrap gap-2 rounded-xl bg-muted/65 p-2">
        <Button ref={addButton} type="button" className="h-11 flex-1" aria-expanded={adding}
          disabled={busy || (!adding && !available.length)} onClick={() => setAdding(!adding)}>
          <Plus aria-hidden="true" /> Lägg till dryck
        </Button>
        <Button type="button" variant="outline" className="h-11 flex-1 bg-card" aria-haspopup="dialog"
          disabled={busy || adding || !drinks.length} onClick={() => setScanning(true)}>
          <ScanBarcode aria-hidden="true" /> Skanna
        </Button>
      </div>
      {adding && <NewCountEntry drinks={available} onCancel={() => setAdding(false)} onAdd={(drink, quantity) => {
        stage(drink.id, "quantity", quantity);
        setAdding(false);
        void saveRow(drink.id);
        requestAnimationFrame(() => addButton.current?.focus());
      }} />}
      {catalogue.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in drycker…</p>}
      {catalogue.isError && <Alert variant="destructive"><AlertTitle>{catalogue.error.message}</AlertTitle>
        <Button type="button" variant="link" onClick={() => void catalogue.refetch()}>Försök igen</Button>
      </Alert>}
    </div>}
    <Form submit={(event) => {
      const { submitter } = event.nativeEvent as SubmitEvent;
      const partial = review?.partial ?? (submitter instanceof HTMLButtonElement && submitter.value === "partial");
      if (busy || adding) return;
      setConfirming(partial ? "partial" : "finish");
    }}>
      <fieldset disabled={busy || adding} className="min-w-0">
        {!review && (listed.length ? <ul aria-label="Räknade drycker" className="divide-y border-y">
          {listed.map(({ drink, row }) => <li key={drink.id}
            className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-start gap-x-2 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_7rem_auto] sm:gap-x-3">
            <div className="pt-1">
              <p className="font-semibold leading-snug wrap-anywhere">{drink.name}</p>
              <p className="text-xs text-muted-foreground">{[drinkMeasurements(drink), !drink.active && "Inaktiv"].filter(Boolean).join(" / ")}</p>
              <RowActivity row={row} />
            </div>
            {quantityInput(drink.id, drink.name)}
            <Button type="button" variant="ghost" size="icon" className="size-11 text-muted-foreground"
              aria-label={`Ta bort ${drink.name}`} onClick={() => {
                void edit(drink.id, { action: "remove", revision: row.revision }).then(() => clear(drink.id), showError);
              }}><Trash2 aria-hidden="true" /></Button>
            <details className="col-span-full text-sm">
              <summary className="w-fit cursor-pointer text-muted-foreground">Anteckning</summary>
              <Input aria-label={`Anteckning för ${drink.name}`} className="mt-2 h-11" maxLength={1000}
                value={pending[drink.id]?.note ?? row.note ?? ""}
                onChange={(event) => stage(drink.id, "note", event.currentTarget.value, row)}
                onBlur={() => { if (!pending[drink.id]?.conflict) void saveRow(drink.id); }} />
            </details>
            {conflictActions(drink.id)}
          </li>)}
        </ul> : !adding && catalogue.isSuccess && <p className="mb-4 rounded-xl border border-dashed bg-muted/20 p-4 text-sm text-muted-foreground">
          {drinks.length ? "Lägg till dryckerna du hittar i kylen och reservlagret." : "Registrera en dryck i produktkatalogen för att börja inventera."}
        </p>)}
        {!review && Object.keys(pending).filter((productId) => !byId.has(productId)).map((productId) => {
          const name = drinks.find((drink) => drink.id === productId)?.name ?? "Dryck";
          return <div key={productId} className="grid gap-2 border-b py-2">
            <p>{name}</p>
            {quantityInput(productId, name)}
            {conflictActions(productId)}
          </div>;
        })}
        {review && <section aria-labelledby={`${formId}-review`}>
          <h2 id={`${formId}-review`} tabIndex={-1} className="text-lg font-semibold outline-none">
            {review.zeroCheck.length ? "Nollinventering" : "Kontrollera inventeringen"}
          </h2>
          {review.zeroCheck.length > 0 && <>
            <p className="text-sm text-muted-foreground">Kontrollera både kylen och reservlagret. Välj Slut eller ange hur många du hittar.</p>
            <ul className="my-4 divide-y border-y">
              {review.zeroCheck.map((drink) => {
                const row = byId.get(drink.id);
                return <li key={drink.id} className="grid grid-cols-[minmax(0,1fr)_auto_5.5rem] items-center gap-2 px-2 py-3">
                  <div><p className="font-semibold">{drink.name}</p>
                    <p className="text-xs text-muted-foreground">Förväntat lager: {drink.expectedStock}</p>
                  </div>
                  <Button type="button" variant={(pending[drink.id]?.quantity ?? row?.quantity?.toString()) === "0" ? "default" : "outline"}
                    className="h-11" aria-label={`Slut för ${drink.name}`} onClick={() => {
                      stage(drink.id, "quantity", "0", row);
                      void saveRow(drink.id);
                    }}>Slut</Button>
                  {quantityInput(drink.id, drink.name)}
                  {conflictActions(drink.id)}
                </li>;
              })}
            </ul>
          </>}
          {review.purchaseProducts.length > 0 && <div className="mt-4 rounded-lg border p-3">
            <p className="font-semibold">Inköp registrerade sedan dryckerna räknades</p>
            <p className="text-sm text-muted-foreground">Bekräfta att antalen stämmer med det som finns nu.</p>
            <ul className="mt-2 grid divide-y">
              {review.purchaseProducts.map((productId) => {
                const name = drinks.find((drink) => drink.id === productId)?.name ?? "Dryck";
                return <li key={productId} className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-2 py-2">
                  <p>{name}</p>{quantityInput(productId, name)}{conflictActions(productId)}
                </li>;
              })}
            </ul>
          </div>}
        </section>}
        <div className="dialog-actions">
          {(inputError || draft.isError) && <Alert variant="destructive" className="w-full">
            <AlertTitle>{inputError ?? draft.error?.message}</AlertTitle>
          </Alert>}
          <p role="status" className="mr-auto text-sm text-muted-foreground">
            {enteredCount} {enteredCount === 1 ? "dryck räknad" : "drycker räknade"}
          </p>
          {review
            ? <Button type="button" variant="outline" className="h-11" onClick={() => {
              reviewedRevision.current = null;
              setReview(null);
              setInputError(null);
            }}>Tillbaka</Button>
            : <Button type="button" variant="ghost" className="h-11" onClick={onDiscard}>Ta bort utkast</Button>}
          <Button type="submit" className="h-11" disabled={!drinks.length}>
            {busy ? "Kontrollerar…" : review?.purchaseProducts.length ? "Bekräfta antal och spara"
              : review || enteredCount === drinks.length ? "Slutför inventering" : "Fortsätt"}
          </Button>
          {!review && <Button type="submit" name="intent" value="partial" variant="outline" className="h-11"
            disabled={!enteredCount}>Spara delinventering</Button>}
        </div>
      </fieldset>
    </Form>
    <AppDialog open={confirming !== null} onClose={() => setConfirming(null)} centered
      title={confirming === "partial" ? "Spara delinventering?" : "Slutför inventering?"}
      description={confirming === "partial"
        ? "Drycker med antal sparas. Drycker utan antal räknas inte med. Utkastet stängs för alla."
        : "Alla räknade drycker sparas. Utkastet stängs för alla."}>
      <div className="dialog-actions">
        <Button type="button" variant="outline" className="h-11" onClick={() => setConfirming(null)}>Avbryt</Button>
        <Button type="button" className="h-11" onClick={() => {
          const partial = confirming === "partial";
          setConfirming(null);
          void submit(partial);
        }}>{confirming === "partial" ? "Spara delinventering" : "Slutför inventering"}</Button>
      </div>
    </AppDialog>
    {scanning && <ProductScanner accepts={(product) => product.kind === "unit"}
      rejection={() => "Streckkoden hör till sprit. Sprit inventeras på sidan Sprit."} onDone={() => setScanning(false)}>
      {(drink, close) => <ScannedCountEntry key={drink.id}
        onAdd={() => edit(drink.id, { action: "add" })}
        onSave={async () => {
          await persist(drink.id);
          close();
        }} onCancel={close} row={byId.get(drink.id)} conflict={conflictActions(drink.id)}
        input={quantityInput(drink.id, drink.name, true)} />}
    </ProductScanner>}
  </>;
}

function ScannedCountEntry({ onAdd, onSave, onCancel, row, input, conflict }: {
  onAdd: () => Promise<unknown>;
  onSave: () => Promise<void>;
  onCancel: () => void;
  row?: StockCountDraftItem;
  input: ReactNode;
  conflict: ReactNode;
}) {
  const add = useRef(onAdd);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    void add.current().then(() => { if (current) setReady(true); }, (error: Error) => { if (current) setError(error.message); });
    return () => { current = false; };
  }, []);

  return <Form className="mt-4 grid gap-2" submit={async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Det gick inte att spara ändringen.");
    } finally {
      setSaving(false);
    }
  }}>
    {ready && <>{row && <RowActivity row={row} />}{input}{conflict}</>}
    {!ready && !error && <p role="status">Hämtar drycken…</p>}
    {error && <Alert variant="destructive"><AlertTitle>{error}</AlertTitle></Alert>}
    <div className="mt-2 flex flex-wrap justify-end gap-2">
      <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Tillbaka</Button>
      <Button type="submit" className="h-11" disabled={!ready || saving}>Spara och fortsätt</Button>
    </div>
  </Form>;
}
