import { useState } from "react";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery } from "@tanstack/react-query";
import { defaultLiquorSellingPriceMinor } from "@klokkylen/contracts/catalogue";
import type { PriceEntry, Product } from "@klokkylen/contracts/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Form } from "~/shared/ui/form";
import { FormTextarea } from "~/shared/ui/form-field";
import { requiredText } from "~/shared/form-validation";
import { Button } from "~/shared/ui/button";
import { catalogueRequest, jsonRequest, sellingPricesQuery } from "./api";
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

export function PriceHistory({ id, today, kind, onSave }: {
  id: string;
  today: string;
  kind: Product["kind"];
  onSave: () => Promise<void>;
}) {
  const path = "/" + id + "/prices";
  const history = useQuery(sellingPricesQuery(id));
  const [editing, setEditing] = useState<"new" | PriceEntry | null>(null);
  const entries = history.data ?? [];
  const current = entries.find((entry) => entry.effectiveDate <= today);
  const upcoming = entries.filter((entry) => entry.effectiveDate > today);
  const previous = entries.filter((entry) => entry.effectiveDate < (current?.effectiveDate ?? today));

  function renderPrice(entry: PriceEntry) {
    return (
      <li key={entry.id} className="py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-semibold tabular-nums">{formatPrice(entry.amountMinor)}</p>
            <p className="text-sm text-muted-foreground">Gäller från <time>{formatDate(entry.effectiveDate)}</time></p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={Boolean(editing)}
            onClick={() => setEditing(entry)}
            aria-label={`Korrigera pris från ${formatDate(entry.effectiveDate)}`}
          >
            Korrigera
          </Button>
        </div>
        {entry.corrections.length > 0 && <PriceEntryAudit entry={entry} />}
      </li>
    );
  }

  return (
    <section className="mt-6 border-t border-border/60 pt-5" aria-label="Försäljningspris">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">Försäljningspris</h3>
        {!editing && <Button variant="outline" size="sm" onClick={() => setEditing("new")}>Prisändring</Button>}
      </div>
      {kind === "liquor" && <p className="mt-1 text-sm text-muted-foreground">Pris per motsvarande 4 cl-snaps med 40 % alkohol.</p>}
      {editing && (
        <PriceForm
          key={editing === "new" ? "new" : editing.id}
          path={path}
          today={today}
          label={kind === "liquor" ? "Försäljningspris per motsvarande snaps (SEK)" : undefined}
          entry={editing === "new" ? undefined : editing}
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
          <summary className="w-fit cursor-pointer text-sm font-medium">Tidigare priser</summary>
          <ul className="mt-1 divide-y divide-border/50">{previous.map(renderPrice)}</ul>
        </details>
      )}
    </section>
  );
}

export function PriceEntryAudit({ entry, inline }: { entry: PriceEntry; inline?: boolean }) {
  const label = `Korrigeringar (${entry.corrections.length})`;
  const createdAt = new Date(entry.createdAt);
  const registeredAt = inline && auditDay.format(createdAt) === entry.effectiveDate
    ? `kl. ${clockTime.format(createdAt)}`
    : auditTime.format(createdAt);
  const registered = <p className={inline ? "text-muted-foreground" : "mt-2"}>
    Registrerad <time dateTime={entry.createdAt}>{registeredAt}</time>
    {!inline && entry.createdBy && ` av ${entry.createdBy}`}
  </p>;
  const corrections = entry.corrections.map((correction) => (
    <div key={correction.revision} className="mt-2 border-l-2 border-border pl-3">
      <p>Tidigare {formatPrice(correction.previousAmountMinor)}, gällde från {formatDate(correction.previousEffectiveDate)}</p>
      <p className="break-words">{correction.reason}</p>
      <p className="text-muted-foreground">
        {auditTime.format(new Date(correction.correctedAt))}
        {correction.correctedBy && ` av ${correction.correctedBy}`}
      </p>
    </div>
  ));
  if (inline) return <>
    {registered}
    {entry.corrections.length > 0 && <section className="mt-3">
      <h3 className="font-medium">{label}</h3>
      {corrections}
    </section>}
  </>;

  return <details className="mt-1 text-sm">
    <summary className="cursor-pointer text-muted-foreground">{entry.corrections.length ? label : "Postuppgifter"}</summary>
    {registered}
    {corrections}
  </details>;
}

function PriceForm({ path, today, label, entry, onSave, onCancel }: {
  path: string;
  today: string;
  label?: string;
  entry?: PriceEntry;
  onSave: () => Promise<void>;
  onCancel: () => void;
}) {
  const defaultValues = {
    amount: entry ? (entry.amountMinor / 100).toFixed(2) : "",
    effectiveDate: entry?.effectiveDate ?? today,
    reason: "",
  };
  const save = useMutation({
    mutationFn: (data: typeof defaultValues) => {
      const price = readPriceFields(data);
      if (!entry) return catalogueRequest(path, jsonRequest("POST", price));
      return catalogueRequest(`${path}/${entry.id}/corrections`, jsonRequest("POST", {
        ...price,
        revision: entry.revision,
        reason: data.reason,
      }));
    },
    onSuccess: onSave,
  });

  const form = useForm({ defaultValues, onSubmit: ({ value }) => save.mutate(value) });

  return (
    <Form className="mt-3 grid gap-3 rounded-md border border-border/60 bg-background p-3" submit={() => form.handleSubmit()}>
      <h4 className="font-semibold">{entry ? `Korrigera pris från ${formatDate(entry.effectiveDate)}` : "Prisändring"}</h4>
      <form.Field name="amount" validators={{ onSubmit: ({ value }) => sellingPriceError(value) }}>
        {(amount) => <form.Field name="effectiveDate">
          {(date) => <PriceFields amount={amount} date={date} defaultDate={defaultValues.effectiveDate} editing={Boolean(entry)} label={label} />}
        </form.Field>}
      </form.Field>
      {entry && <form.Field name="reason" validators={{ onSubmit: ({ value }) => requiredText(value, "Ange en orsak till korrigeringen.") }}>
        {(field) => <FormTextarea field={field} label="Orsak till korrigering" control={{ "aria-required": true, maxLength: 1000, rows: 2 }} />}
      </form.Field>}
      {save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>{entry ? "Spara korrigering" : "Spara pris"}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={save.isPending}>Avbryt</Button>
      </div>
    </Form>
  );
}
