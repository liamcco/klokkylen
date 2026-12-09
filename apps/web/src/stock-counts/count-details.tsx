import { useForm } from "@tanstack/react-form";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isOutsideCorrectionWindow } from "@klokkylen/contracts/corrections";
import { maxStockQuantity, type StockCountItem } from "@klokkylen/contracts/stock-counts";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { AppDialog } from "~/shared/ui/dialog";
import { Button } from "~/shared/ui/button";
import { Disclosure } from "~/shared/ui/disclosure";
import { Form } from "~/shared/ui/form";
import { FormInput } from "~/shared/ui/form-field";
import { decimal, wholeNumber } from "~/shared/form-validation";
import { formatPrice, readOptionalDecimal } from "~/catalogue/format";
import { ApiError } from "~/shared/api";
import { DraftRenewal } from "~/auth/draft-renewal";
import { useDraftGuard } from "~/stock-records/use-draft-guard";
import { stockCountDraftQuery, stockCountQuery } from "./api";
import { correctStockCountOptions } from "./mutations";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });

const previousCountDate = new Intl.DateTimeFormat("en-AU", {
  day: "numeric", month: "numeric", year: "2-digit", timeZone: "Europe/Oslo",
});

function CountTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

export function CountDetails({ id, inline }: { id: string; inline?: boolean }) {
  const [editing, setEditing] = useState<StockCountItem | null>(null);
  const count = useQuery(stockCountQuery(id));
  const locked = count.data && isOutsideCorrectionWindow(count.data.countedAt);
  const { data: draft } = useQuery(stockCountDraftQuery);
  const undoAvailable = draft?.state === "finished" && draft.countId === id &&
    draft.undoUntil !== null && Date.parse(draft.undoUntil) > Date.now();
  const report = count.data?.report;
  const resolvingItem = report && count.data?.items.find((item) => item.productId === report.productId);

  return (
    <div className="text-sm">
      {count.isPending && <p role="status" className="text-muted-foreground">Läser in inventering…</p>}
      {count.isError && <Alert variant="destructive">
        <AlertTitle>{count.error instanceof ApiError && count.error.status === 404 ? "Inventeringen finns inte." : count.error.message}</AlertTitle>
        {!(count.error instanceof ApiError && count.error.status === 404) && <Button variant="link" className="w-fit px-0" onClick={() => void count.refetch()}>Försök igen</Button>}
      </Alert>}
      {count.data && <>
        {report && <Badge variant="secondary" className="mb-2">Från rapport</Badge>}
        <p className="text-muted-foreground">Inventerad <CountTime value={count.data.countedAt} /></p>
        {count.data.savedBy && <p className="mb-2 text-muted-foreground">Sparad av {count.data.savedBy}</p>}
        {report && <p className="mb-2 text-muted-foreground">
          <strong>{report.decision === "confirmed" ? "Slut bekräftat." : "Dryck fanns kvar."}</strong>{" "}
          Rapporterad <CountTime value={report.reportedAt} />{report.reportedBy && ` av ${report.reportedBy}`}.
          {resolvingItem && resolvingItem.revision > 1 &&
            ` Ursprungligt antal var ${report.resolvedQuantity}.`}
        </p>}
        {locked && <p className="mb-2 text-muted-foreground">Inventeringar som är äldre än 30 dagar kan bara visas.</p>}
        <ul className="divide-y rounded-lg border px-3">
          {count.data.items.map((item) => (
            <li key={item.productId} className="grid gap-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="break-words font-semibold">{item.productName}</h3>
                {!locked && !undoAvailable && <Button type="button" variant="outline" size="sm" className="min-h-10" aria-haspopup="dialog" onClick={() => setEditing(item)}>
                  Korrigera antal<span className="sr-only"> för {item.productName}</span>
                </Button>}
              </div>
              {item === resolvingItem ? <>
                <p>Räknat antal <strong className="tabular-nums">{item.quantity}</strong></p>
                <Disclosure label="Lagerdetaljer" summaryClassName="w-fit cursor-pointer text-muted-foreground">
                  <div className="mt-2 grid gap-2"><CountItemStockDetails id={id} item={item} hideQuantity /></div>
                </Disclosure>
              </> : <CountItemStockDetails id={id} item={item} />}
              {item.note && <p className="break-words">{item.note}</p>}
              {item.corrections.length > 0 && (
                <Disclosure inline={inline && item !== resolvingItem} label={`Korrigeringshistorik (${item.corrections.length})`}
                  className="text-muted-foreground" summaryClassName="w-fit cursor-pointer">
                  <ul className="mt-2 grid gap-2 border-l pl-3">
                    {item.corrections.map((correction, index) => {
                      const nextQuantity = item.corrections[index - 1]?.previousQuantity ?? item.quantity;
                      return <li key={correction.revision} className="break-words">
                        <p>Korrigerad <CountTime value={correction.correctedAt} />{correction.correctedBy && ` av ${correction.correctedBy}`}</p>
                        {correction.previousQuantity !== nextQuantity && <p className="tabular-nums">
                          <del><span className="sr-only">Tidigare antal </span>{correction.previousQuantity}</del>{" "}
                          <span className="sr-only">Korrigerat antal </span>{nextQuantity}
                        </p>}
                        {correction.previousOpeningUnitCostMinor !==
                          (index === 0 ? item.openingUnitCostMinor : item.corrections[index - 1]?.previousOpeningUnitCostMinor) && (
                          <p>Tidigare inköpspris per enhet var {correction.previousOpeningUnitCostMinor === null
                            ? "okänt" : formatPrice(correction.previousOpeningUnitCostMinor)}.</p>
                        )}
                        {correction.previousNote && <p>Tidigare anteckning: {correction.previousNote}</p>}
                      </li>;
                    })}
                  </ul>
                </Disclosure>
              )}
            </li>
          ))}
        </ul>
      </>}
      <AppDialog open={editing !== null} onClose={() => setEditing(null)}
        title="Korrigera inventering" description={editing?.productName}>
        {editing && <CorrectionForm id={id} original={editing} close={() => setEditing(null)} />}
      </AppDialog>
    </div>
  );
}

function CountItemStockDetails({ id, item, hideQuantity }: { id: string; item: StockCountItem; hideQuantity?: boolean }) {
  return <>
    {item.previousCountedAt && <p className="text-muted-foreground">
      Senast räknad <time dateTime={item.previousCountedAt}>{previousCountDate.format(new Date(item.previousCountedAt))}</time>
    </p>}
    {(!hideQuantity || item.expectedQuantity !== null) && <dl className="flex flex-wrap gap-x-6 gap-y-2">
      {!hideQuantity && <div>
        <dt>{item.expectedQuantity === null ? "Ingångslager" : "Räknat"}</dt><dd className="font-semibold tabular-nums">{item.quantity}</dd>
      </div>}
      {item.expectedQuantity !== null && <>
        <div><dt>Förväntat lager</dt><dd className="font-semibold tabular-nums">{item.expectedQuantity}</dd></div>
        <div><dt>Uppskattad försäljning</dt><dd className="font-semibold tabular-nums">{item.inferredSales}</dd></div>
        {item.stockAdjustment > 0 && <div><dt>Lagerjustering</dt><dd className="font-semibold tabular-nums">+{item.stockAdjustment}</dd></div>}
      </>}
    </dl>}
    {(item.openingUnitCostMinor !== null || (item.previousCountedAt === null && item.openingCostCountId === null)) && (
      <p>Inköpspris per enhet {item.openingUnitCostMinor === null ? "okänt" : formatPrice(item.openingUnitCostMinor)}</p>
    )}
    {item.previousCountedAt === null && item.openingCostCountId !== null && item.openingCostCountId !== id && (
      <p className="text-muted-foreground">Inköpspris per enhet registrerat vid en annan inventering.</p>
    )}
  </>;
}

function CorrectionForm({ id, original, close }: { id: string; original: StockCountItem; close: () => void }) {
  const queryClient = useQueryClient();
  const { markDirty, markSaved, discardDialog } = useDraftGuard();
  const save = useMutation(correctStockCountOptions(queryClient));
  const canEditCost = original.openingCostCountId === id ||
    (original.previousCountedAt === null && original.openingCostCountId === null);
  const form = useForm({
    defaultValues: {
      quantity: String(original.quantity),
      openingUnitCost: original.openingUnitCostMinor === null ? "" : String(original.openingUnitCostMinor / 100),
    },
    listeners: { onChange: markDirty },
    onSubmit: ({ value }) => {
      const amount = canEditCost ? readOptionalDecimal(value.openingUnitCost, "ett inköpspris per enhet", 2) : null;
      save.mutate({
        id,
        productId: original.productId,
        body: {
          quantity: Number(value.quantity),
          revision: original.revision,
          openingUnitCostMinor: canEditCost ? (amount === null ? null : Math.round(amount * 100)) : undefined,
        },
      }, { onSuccess: () => { markSaved(); close(); } });
    },
  });

  return (
    <Form submit={() => form.handleSubmit()}>
      <DraftRenewal />
      {discardDialog}
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-3">
        <form.Field name="quantity" validators={{ onSubmit: ({ value }) => wholeNumber(value, 0, maxStockQuantity) }}>
          {(field) => <FormInput field={field} label="Korrigerat antal" control={{ className: "w-28", inputMode: "numeric", "aria-required": true }} />}
        </form.Field>
        {canEditCost && <form.Field name="openingUnitCost" validators={{ onSubmit: ({ value }) =>
          decimal(value, { label: "ett inköpspris per enhet", max: maxStockQuantity / 100 }),
        }}>
          {(field) => <FormInput field={field} label="Inköpspris per enhet (SEK, valfritt)" control={{ className: "w-40", inputMode: "decimal" }} />}
        </form.Field>}
        <div className="dialog-actions mt-2">
          {save.error && <Alert variant="destructive" className="w-full">
            <AlertTitle>{save.error.message}</AlertTitle>
          </Alert>}
          <Button type="button" variant="outline" className="h-11" onClick={close}>Avbryt</Button>
          <Button type="submit" className="h-11" disabled={save.isPending}>{save.isPending ? "Sparar…" : "Spara korrigering"}</Button>
        </div>
      </fieldset>
    </Form>
  );
}
