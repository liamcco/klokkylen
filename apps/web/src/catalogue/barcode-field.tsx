import { useRef } from "react";
import { Barcode, Plus, X } from "lucide-react";
import { Button } from "~/shared/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "~/shared/ui/field";
import { Input } from "~/shared/ui/input";

export function barcodeProblem(barcode: string, barcodes: string[]) {
  if (barcode.length > 128 || /[\r\n\0]/.test(barcode)) return "Ange en streckkod på högst 128 tecken.";
  if (barcodes.includes(barcode)) return "Streckkoden finns redan i listan.";
  if (barcodes.length >= 100) return "Du kan lägga till högst 100 streckkoder.";
  return "";
}

export function BarcodeField({ barcodes, draft, error, onDraft, onError, onChange }: {
  barcodes: string[];
  draft: string;
  error: string;
  onDraft: (draft: string) => void;
  onError: (error: string) => void;
  onChange: (barcodes: string[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);

  function addBarcode() {
    const barcode = draft.trim();
    if (!barcode) return;
    const problem = barcodeProblem(barcode, barcodes);
    onError(problem);
    if (!problem) {
      onChange([...barcodes, barcode]);
      onDraft("");
    }
    input.current?.focus();
  }

  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor="barcode">Streckkoder</FieldLabel>
      <div className="flex gap-2">
        <Input
          ref={input}
          id="barcode"
          placeholder="Ange en streckkod"
          inputMode="numeric"
          autoComplete="off"
          value={draft}
          aria-describedby={error ? "barcode-hint barcode-error" : "barcode-hint"}
          aria-invalid={Boolean(error)}
          onChange={(event) => {
            onDraft(event.target.value);
            onError("");
          }}
          onPaste={(event) => {
            if (/[\r\n]/.test(event.clipboardData.getData("text").trim())) {
              event.preventDefault();
              onError("Klistra in en streckkod i taget.");
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              addBarcode();
            }
          }}
        />
        <Button type="button" variant="outline" onClick={addBarcode} disabled={!draft.trim()}>
          <Plus data-icon="inline-start" />
          Add
        </Button>
      </div>
      <FieldDescription id="barcode-hint">Valfritt. Lägg till varje streckkod separat.</FieldDescription>
      {error && <FieldError id="barcode-error">{error}</FieldError>}
      {barcodes.length > 0 && (
        <ul aria-label="Tillagda streckkoder" className="divide-y rounded-md border">
          {barcodes.map((barcode) => (
            <li key={barcode} className="flex items-center gap-2 py-1 pr-1 pl-3 text-sm">
              <Barcode aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 break-all tabular-nums">{barcode}</span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={`Ta bort streckkod ${barcode}`}
                onClick={() => {
                  onChange(barcodes.filter((item) => item !== barcode));
                  onError("");
                  input.current?.focus();
                }}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Field>
  );
}
