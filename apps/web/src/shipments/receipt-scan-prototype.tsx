import { useState } from "react";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { formatPrice } from "../catalogue/format";
import { parseSystembolagetReceipt, type ScannedReceiptLine } from "./systembolaget-receipt-prototype";

export function ReceiptScanPrototype({ availableRows, onApply }: {
  availableRows: number;
  onApply: (rows: ScannedReceiptLine[]) => void;
}) {
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [applied, setApplied] = useState(false);
  const receipt = parseSystembolagetReceipt(text);
  const tooManyRows = receipt.items.length > availableRows;

  async function scan(file: File) {
    setReading(true);
    setText("");
    setError("");
    setApplied(false);
    try {
      const { readReceiptPhoto } = await import("./receipt-ocr-prototype");
      const result = await readReceiptPhoto(file);
      if (result) setText(result);
      else setError("Ingen text hittades. Prova en skarpare bild eller lägg till rader manuellt.");
    } catch {
      setError("Kunde inte läsa bilden. Prova en annan bild eller lägg till rader manuellt.");
    } finally {
      setReading(false);
    }
  }

  return (
    <details className="min-w-0 rounded-xl border p-3">
      <summary className="cursor-pointer font-medium">Skanna kvitto (prototyp)</summary>
      <div className="mt-3 grid gap-3 text-sm">
        <p>Prova ett foto från Systembolaget. Bilden läses i din webbläsare.</p>
        <Label className="grid gap-2">
          Kvittobild (JPEG eller PNG)
          <Input type="file" accept="image/jpeg,image/png" disabled={reading} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void scan(file);
          }} />
        </Label>
        {reading && <p role="status">Läser kvittot…</p>}
        {error && <p role="alert">{error}</p>}
        {text && <>
          {!receipt.isSystembolaget && <p role="status">Hittade inget Systembolaget-kvitto i bildens text.</p>}
          {receipt.isSystembolaget && receipt.items.length === 0 && <p role="status">Hittade inga läsbara kvittorader.</p>}
          {receipt.items.length > 0 && <>
            <ul className="grid gap-1">
              {receipt.items.map((item, index) => (
                <li key={index} className="break-words">{item.description} · {item.quantity} × {formatPrice(item.unitPriceMinor)}</li>
              ))}
            </ul>
            {receipt.totalMinor !== null && <p>Avläst kvittosumma {formatPrice(receipt.totalMinor)}</p>}
            {receipt.adjustments.length > 0 && (
              <p className="break-words">Pant och avdrag att kontrollera manuellt: {receipt.adjustments.join(" · ")}</p>
            )}
            <Button type="button" variant="outline" className="w-fit" disabled={applied || tooManyRows} onClick={() => {
              onApply(receipt.items);
              setApplied(true);
            }}>
              {applied ? "Kvittorader tillagda" : "Lägg till föreslagna rader"}
            </Button>
            {tooManyRows && !applied && <p>För många kvittorader. Högst 100 rader per inköp.</p>}
            {applied && <p role="status">Välj produkter och kontrollera antal, priser och pant före sparning.</p>}
          </>}
          <details>
            <summary className="cursor-pointer">Avläst text</summary>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs">{text}</pre>
          </details>
        </>}
      </div>
    </details>
  );
}
