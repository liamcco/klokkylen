import { useRef, useState } from "react";
import { Barcode, Plus, ScanBarcode, X } from "lucide-react";
import { BarcodeCamera } from "~/shared/ui/barcode-camera";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { Field, FieldError, FieldLabel } from "~/shared/ui/field";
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
  const [scanning, setScanning] = useState(false);
  const scanned = useRef(false);
  const rejected = useRef<string>(undefined);

  function addScanned(barcode: string) {
    const problem = barcodeProblem(barcode, barcodes);
    if (problem) return problem;
    scanned.current = true;
    onError("");
    onChange([...barcodes, barcode]);
    setScanning(false);
    requestAnimationFrame(() => input.current?.focus());
  }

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
          aria-describedby={error ? "barcode-error" : undefined}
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
        <Button type="button" variant="outline" aria-haspopup="dialog" onClick={() => { scanned.current = false; setScanning(true); }}>
          <ScanBarcode data-icon="inline-start" />
          Skanna
        </Button>
      </div>
      {scanning && <AppDialog open onClose={() => setScanning(false)} title="Skanna streckkod"
        description="Rikta kameran mot streckkoden. Den läggs till så fort den känns igen.">
        <BarcodeCamera onFrame={(barcode, { showError, stop }) => {
          if (!barcode) { rejected.current = undefined; return; }
          if (scanned.current || barcode === rejected.current) return;
          const problem = addScanned(barcode);
          if (problem) { rejected.current = barcode; showError(problem); }
          else stop();
        }} />
        <div className="dialog-actions">
          <Button type="button" variant="outline" className="h-11" onClick={() => setScanning(false)}>Avbryt</Button>
        </div>
      </AppDialog>}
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
