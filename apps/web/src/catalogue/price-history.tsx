import { useState } from "react";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery } from "@tanstack/react-query";
import { defaultLiquorSellingPriceMinor } from "@klokkylen/contracts/catalogue";
import { maxReasonLength } from "@klokkylen/contracts/ledger";
import type { PriceEntry, Product } from "@klokkylen/contracts/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Form } from "~/shared/ui/form";
import { Textarea } from "~/shared/ui/textarea";
import { Button } from "~/shared/ui/button";
import { voidRecord } from "~/records/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { catalogueRequest, sellingPricesQuery } from "./api";
import { PriceFields, sellingPriceError } from "./price-fields";
import { formatDate, formatPrice, readPriceFields } from "./format";

const auditDay = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Oslo",
});
const clockTime = new Intl.DateTimeFormat("sv-SE", { timeStyle: "short", timeZone: "Europe/Oslo" });

const auditTime = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Oslo",
});

export function PriceHistory({ id, today, kind, pourMl, onSave }: {
  id: string;
  today: string;
  kind: Product["kind"];
  pourMl: number | null;
  onSave: () => Promise<void>;
}) {
  const path = "/" + id + "/prices";
  const history = useQuery(sellingPricesQuery(id));
  const [editing, setEditing] = useState<"new" | PriceEntry | null>(null);
  const [voiding, setVoiding] = useState<PriceEntry | null>(null);
  const entries = history.data ?? [];
  const applicable = entries.filter((entry) => entry.status === "saved");
  const current = applicable.find((entry) => entry.effectiveDate <= today);
  const upcoming = applicable.filter((entry) => entry.effectiveDate > today);
  const previous = entries.filter((entry) => entry !== current && !upcoming.includes(entry));
  const label = kind === "liquor" ? `Försäljningspris per shot (${(pourMl ?? 40) / 10} cl, SEK)` : undefined;

  function renderPrice(entry: PriceEntry) {
    const voided = entry.status === "void";
    return (
      <li key={entry.id} className="py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className={voided ? "text-muted-foreground line-through" : undefined}>
            <p className="font-semibold tabular-nums">{formatPrice(entry.amountMinor)}</p>
            <p className="text-sm">Gäller från <time>{formatDate(entry.effectiveDate)}</time></p>
          </div>
          {!voided && <Button
            variant="ghost"
            size="sm"
            disabled={Boolean(editing || voiding)}
            onClick={() => setVoiding(entry)}
            aria-label={`Makulera pris från ${formatDate(entry.effectiveDate)}`}
          >
            Makulera
          </Button>}
        </div>
        {voiding?.id === entry.id && <VoidPriceForm
          entry={entry}
          onCancel={() => setVoiding(null)}
          onVoided={async () => {
            setVoiding(null);
            await onSave();
          }}
        />}
        <PriceEntryAudit entry={entry} />
      </li>
    );
  }

  return (
    <section className="mt-6 border-t border-border/60 pt-5" aria-label="Försäljningspris">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">Försäljningspris</h3>
        {!editing && <Button variant="outline" size="sm" onClick={() => setEditing("new")}>Prisändring</Button>}
      </div>
      {kind === "liquor" && <p className="mt-1 text-sm text-muted-foreground">Pris per shot om {(pourMl ?? 40) / 10} cl.</p>}
      {editing && (
        <PriceForm
          path={path}
          today={today}
          label={label}
          onCancel={() => setEditing(null)}
          onSave={async () => {
            setEditing(null);
            await onSave();
          }}
        />
      )}
      {history.isPending && <p role="status" className="mt-3">Läser in försäljningspriser…</p>}
      {history.isError && (
        <Alert variant="destructive" className="mt-3">
          <AlertTitle>{history.error.message}</AlertTitle>
          <Button variant="link" className="w-fit px-0" onClick={() => void history.refetch()}>Försök igen</Button>
        </Alert>
      )}
      {kind === "liquor" && history.data && !current && <p className="mt-3">
        <span className="font-semibold tabular-nums">{formatPrice(defaultLiquorSellingPriceMinor)}</span>{" "}
        <span className="text-sm text-muted-foreground">Standardpris</span>
      </p>}
      {(current || upcoming.length > 0) && (
        <ul className="mt-3 divide-y divide-border/50">
          {current && renderPrice(current)}
          {upcoming.map(renderPrice)}
        </ul>
      )}
      {previous.length > 0 && (
        <details className="mt-3">
          <summary className="w-fit cursor-pointer text-sm font-medium">Tidigare och makulerade priser</summary>
          <ul className="mt-1 divide-y divide-border/50">{previous.map(renderPrice)}</ul>
        </details>
      )}
    </section>
  );
}

/** Who saved a price and when, and for a voided price who voided it, when and why. */
export function PriceEntryAudit({ entry, inline }: { entry: PriceEntry; inline?: boolean }) {
  const savedAt = new Date(entry.savedAt);
  const saved = auditDay.format(savedAt) === entry.effectiveDate && inline
    ? `kl. ${clockTime.format(savedAt)}`
    : auditTime.format(savedAt);
  const lines = <>
    <p className={inline ? "text-muted-foreground" : "mt-2"}>
      Registrerad <time dateTime={entry.savedAt}>{saved}</time>
      {!inline && entry.savedBy && ` av ${entry.savedBy}`}
    </p>
    {entry.status === "void" && entry.voidedAt && <div className="mt-2 border-l-2 border-border pl-3">
      <p>Makulerad <time dateTime={entry.voidedAt}>{auditTime.format(new Date(entry.voidedAt))}</time>
        {entry.voidedBy && ` av ${entry.voidedBy}`}</p>
      <p className="break-words">{entry.voidReason}</p>
    </div>}
  </>;
  if (inline) return lines;
  return <details className="mt-1 text-sm">
    <summary className="cursor-pointer text-muted-foreground">{entry.status === "void" ? "Makulerad" : "Postuppgifter"}</summary>
    {lines}
  </details>;
}

function VoidPriceForm({ entry, onVoided, onCancel }: { entry: PriceEntry; onVoided: () => Promise<void>; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const makeVoid = useMutation({ mutationFn: () => voidRecord(entry.id, { reason }), onSuccess: onVoided });
  return <Form className="mt-3 grid gap-3 rounded-md border border-border/60 bg-background p-3" submit={() => {
    if (!reason.trim()) return setMissing(true);
    makeVoid.mutate();
  }}>
    <fieldset disabled={makeVoid.isPending} className="grid gap-3">
      <label className="grid gap-1.5 text-sm font-medium">
        Anledning till makuleringen
        <Textarea value={reason} maxLength={maxReasonLength} rows={2} aria-required aria-invalid={missing || undefined}
          onChange={(event) => { setReason(event.target.value); setMissing(false); }} />
      </label>
      {missing && <p role="alert" className="text-sm text-destructive">Ange varför priset makuleras.</p>}
      {makeVoid.error && <Alert variant="destructive"><AlertTitle>{makeVoid.error.message}</AlertTitle></Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="destructive">{makeVoid.isPending ? "Makulerar…" : "Makulera pris"}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>Avbryt</Button>
      </div>
    </fieldset>
  </Form>;
}

function PriceForm({ path, today, label, onSave, onCancel }: {
  path: string;
  today: string;
  label?: string;
  onSave: () => Promise<void>;
  onCancel: () => void;
}) {
  const defaultValues = { amount: "", effectiveDate: today };
  const save = useMutation({
    mutationFn: (data: typeof defaultValues) => submitInventoryOperation("price" + path, readPriceFields(data),
      (request) => catalogueRequest(path, request)),
    onSuccess: onSave,
  });

  const form = useForm({ defaultValues, onSubmit: ({ value }) => save.mutate(value) });

  return (
    <Form className="mt-3 grid gap-3 rounded-md border border-border/60 bg-background p-3" submit={() => form.handleSubmit()}>
      <h4 className="font-semibold">Prisändring</h4>
      <form.Field name="amount" validators={{ onSubmit: ({ value }) => sellingPriceError(value) }}>
        {(amount) => <form.Field name="effectiveDate">
          {(date) => <PriceFields amount={amount} date={date} defaultDate={defaultValues.effectiveDate} label={label} />}
        </form.Field>}
      </form.Field>
      {save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>Spara pris</Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={save.isPending}>Avbryt</Button>
      </div>
    </Form>
  );
}
