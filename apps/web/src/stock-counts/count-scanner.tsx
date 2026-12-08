import { Dialog } from "@base-ui/react/dialog";
import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import type { Product } from "../../../../shared/catalogue";
import { maxStockQuantity } from "../../../../shared/stock-counts";
import { BarcodeCamera } from "~/shared/ui/barcode-camera";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { productsQuery } from "../catalogue/api";
import { drinkMeasurements } from "../catalogue/format";
import { RegisterScannedProduct } from "../catalogue/register-scanned-product";

export function CountScanner({ drinks, quantities, onQuantity, onDone }: {
  drinks: Product[];
  quantities: Record<string, string>;
  onQuantity: (id: string, quantity: string) => void;
  onDone: () => void;
}) {
  const quantityId = useId();
  const input = useRef<HTMLInputElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const [drink, setDrink] = useState<Product | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const catalogue = useQuery(productsQuery);
  const lastBarcode = useRef<string | undefined>(undefined);
  const missedFrame = useRef(false);
  const measurements = drink ? drinkMeasurements(drink) : "";

  return (
    <AppDialog open onClose={onDone} title="Skanningsläge"
      description="Rikta kameran mot streckkoden på burken eller flaskan.">
      <BarcodeCamera onFrame={(barcode, { showError }) => {
        // Wait for two missed frames before accepting the same code again.
        if (!barcode) {
          if (missedFrame.current) lastBarcode.current = undefined;
          missedFrame.current = true;
          return;
        }
        missedFrame.current = false;
        if (drink || unknownBarcode || barcode === lastBarcode.current) return;
        lastBarcode.current = barcode;
        const match = drinks.find((product) => product.barcodes.includes(barcode));
        if (match) setDrink(match);
        else if (catalogue.data?.products.some((product) => product.barcodes.includes(barcode))) {
          showError("Streckkoden hör till sprit. Sprit inventeras på sidan Sprit.");
        } else if (catalogue.data) setUnknownBarcode(barcode);
      }} />
      <div className="dialog-actions">
        <Button ref={done} type="button" className="h-11" onClick={onDone}>Klar</Button>
      </div>

      {unknownBarcode && <RegisterScannedProduct barcode={unknownBarcode} kind="unit"
        onCancel={() => setUnknownBarcode(null)}
        onSave={(product) => {
          setUnknownBarcode(null);
          setDrink(product);
        }} />}

      <Dialog.Root open={Boolean(drink)} disablePointerDismissal onOpenChange={(open) => {
        if (!open) setDrink(null);
      }}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-foreground/55" />
          <Dialog.Popup initialFocus={input} finalFocus={done}
            className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm -translate-1/2 overflow-y-auto rounded-2xl border bg-card p-4 shadow-xl outline-none sm:p-5">
            {drink && <>
              <Dialog.Title className="text-lg font-semibold wrap-anywhere">{drink.name}</Dialog.Title>
              {measurements && <Dialog.Description className="mt-1 text-sm text-muted-foreground">
                {measurements}
              </Dialog.Description>}
              <form className="mt-4 grid gap-2" onSubmit={(event) => {
                event.preventDefault();
                const quantity = new FormData(event.currentTarget).get("quantity");
                if (typeof quantity === "string") onQuantity(drink.id, quantity);
                setDrink(null);
              }}>
                <Label htmlFor={quantityId}>Antal</Label>
                <Input ref={input} id={quantityId} name="quantity" defaultValue={quantities[drink.id] ?? ""}
                  type="number" className="h-11 tabular-nums" inputMode="numeric"
                  min={0} max={maxStockQuantity} step={1} required />
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  <Dialog.Close render={<Button type="button" variant="outline" className="h-11" />}>Avbryt</Dialog.Close>
                  <Button type="submit" className="h-11">Spara och fortsätt</Button>
                </div>
              </form>
            </>}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </AppDialog>
  );
}
