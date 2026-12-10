import { useForm } from "@tanstack/react-form";
import { useState } from "react";
import { maxReasonLength } from "@klokkylen/contracts/ledger";
import { localDateTime, readLocalDateTime, validateLocalDateTime } from "~/shared/date-time";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { DateTimeField } from "~/shared/ui/date-picker";
import { Form } from "~/shared/ui/form";
import { Textarea } from "~/shared/ui/textarea";

type SaveState = { error: Error | null; isPending: boolean };

/** Töm: when the bottle was emptied, now by default. */
export function EmptyForm({ initial, onSubmit, onClose, save }: {
  initial: Date;
  onSubmit: (effectiveAt: string) => void;
  onClose: () => void;
  save: SaveState;
}) {
  const form = useForm({
    defaultValues: { emptiedAt: localDateTime(initial) },
    onSubmit: ({ value }) => onSubmit(readLocalDateTime(value.emptiedAt, "tömningstid", initial).toISOString()),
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

/** Makulera an Öppna or Töm with a reason. */
export function VoidForm({ label, onSubmit, onClose, save }: {
  label: string;
  onSubmit: (reason: string) => void;
  onClose: () => void;
  save: SaveState;
}) {
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  return <Form submit={() => reason.trim() ? onSubmit(reason) : setMissing(true)}>
    <fieldset disabled={save.isPending} className="grid gap-3">
      <label className="grid gap-1.5 text-sm font-medium" htmlFor="bottle-void-reason">
        Anledning
        <Textarea id="bottle-void-reason" value={reason} maxLength={maxReasonLength} aria-required aria-invalid={missing || undefined}
          aria-describedby={missing ? "bottle-void-reason-error" : undefined}
          onChange={(event) => { setReason(event.target.value); setMissing(false); }} />
      </label>
      {missing && <p id="bottle-void-reason-error" className="text-sm text-destructive">Ange varför den makuleras.</p>}
      <FormActions label={label} save={save} onClose={onClose} />
    </fieldset>
  </Form>;
}

export function FormActions({ label, save, onClose }: { label: string; save: SaveState; onClose: () => void }) {
  return <>
    {save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit">{save.isPending ? "Sparar…" : label}</Button>
      <Button type="button" variant="outline" onClick={onClose}>Avbryt</Button>
    </div>
  </>;
}
