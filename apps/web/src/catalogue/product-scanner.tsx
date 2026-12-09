import { Dialog } from "@base-ui/react/dialog";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import type { Product, ProductDetails } from "@klokkylen/contracts/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { BarcodeCamera } from "~/shared/ui/barcode-camera";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { productsQuery } from "./api";
import { drinkMeasurements } from "./format";
import { RegisterScannedProduct } from "./register-scanned-product";

/** Scan mode: matches barcodes to the catalogue, registers unknown ones, and shows `children` for the scanned product. */
export function ProductScanner({ accepts, rejection, registerKind, onDone, onScan, onUnknown, children }: {
  /** Whether a scanned catalogue product can be used here. */
  accepts: (product: Product) => boolean;
  /** Shown when a scanned catalogue product can't be used here. */
  rejection: (product: Product) => string;
  /** Enables registration and sets the default product kind. */
  registerKind?: ProductDetails["kind"];
  onDone: () => void;
  /** Takes the scanned product instead of showing `children`. */
  onScan?: (product: Product) => void;
  onUnknown?: (barcode: string) => void;
  /** The form for a scanned product. Call `close` to go back to scanning. */
  children?: (product: Product, close: () => void) => ReactNode;
}) {
  const done = useRef<HTMLButtonElement>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const catalogue = useQuery(productsQuery);
  const lastBarcode = useRef<string | undefined>(undefined);
  const missedFrame = useRef(false);
  const measurements = product ? drinkMeasurements(product) : "";
  const pick = onScan ?? setProduct;

  return (
    <AppDialog open onClose={onDone} title="Skanningsläge"
      description="Rikta kameran mot streckkoden på burken eller flaskan.">
      {!catalogue.data ? (
        catalogue.isError ? <Alert variant="destructive">
          <AlertTitle>{catalogue.error.message}</AlertTitle>
          <Button type="button" variant="link" onClick={() => void catalogue.refetch()}>Försök igen</Button>
        </Alert>
          : <p role="status" className="text-sm text-muted-foreground">Läser in produktkatalogen…</p>
      ) : <BarcodeCamera onFrame={(barcode, { showError }) => {
        // Wait for two missed frames before accepting the same code again.
        if (!barcode) {
          if (missedFrame.current) lastBarcode.current = undefined;
          missedFrame.current = true;
          return;
        }
        missedFrame.current = false;
        if (product || unknownBarcode || barcode === lastBarcode.current || !catalogue.data) return;
        lastBarcode.current = barcode;
        setNotice("");
        const match = catalogue.data.products.find((item) => item.barcodes.includes(barcode));
        if (match) {
          if (accepts(match)) pick(match);
          else showError(rejection(match));
        } else if (registerKind) {
          setUnknownBarcode(barcode);
        } else if (onUnknown) {
          onUnknown(barcode);
        } else {
          showError("Okänd streckkod. Du kan lägga till drycken när du registrerar ett inköp under Inventeringar och inköp.");
        }
      }} />}
      {notice && <Alert variant="destructive" className="mt-3"><AlertTitle>{notice}</AlertTitle></Alert>}
      <div className="dialog-actions">
        <Button ref={done} type="button" className="h-11" onClick={onDone}>Klar</Button>
      </div>

      {unknownBarcode && registerKind && <RegisterScannedProduct barcode={unknownBarcode} kind={registerKind}
        onCancel={() => setUnknownBarcode(null)}
        onSave={(registered) => {
          setUnknownBarcode(null);
          if (accepts(registered)) pick(registered);
          else setNotice(rejection(registered));
        }} />}

      <Dialog.Root open={Boolean(product)} disablePointerDismissal onOpenChange={(open) => {
        if (!open) setProduct(null);
      }}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-foreground/55" />
          <Dialog.Popup finalFocus={done}
            className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm -translate-1/2 overflow-y-auto rounded-2xl border bg-card p-4 shadow-xl outline-none sm:p-5">
            {product && <>
              <Dialog.Title className="text-lg font-semibold wrap-anywhere">{product.name}</Dialog.Title>
              {measurements && <Dialog.Description className="mt-1 text-sm text-muted-foreground">
                {measurements}
              </Dialog.Description>}
              {children?.(product, () => setProduct(null))}
            </>}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </AppDialog>
  );
}

/** Cancel and submit buttons for a scanned product's form. */
export function ScannedProductActions({ disabled = false }: { disabled?: boolean }) {
  return (
    <div className="mt-2 flex flex-wrap justify-end gap-2">
      <Dialog.Close render={<Button type="button" variant="outline" className="h-11" />}>Avbryt</Dialog.Close>
      <Button type="submit" className="h-11" disabled={disabled}>Spara och fortsätt</Button>
    </div>
  );
}
