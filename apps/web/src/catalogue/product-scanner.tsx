import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState, type ReactNode } from "react";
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
  const productTitle = useId();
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
    <AppDialog open onClose={onDone} title="Skanna"
      description="Rikta kameran mot streckkoden på burken eller flaskan.">
      {!catalogue.data ? (
        catalogue.isError ? <Alert variant="destructive">
          <AlertTitle>{catalogue.error.message}</AlertTitle>
          <Button type="button" variant="link" onClick={() => void catalogue.refetch()}>Försök igen</Button>
        </Alert>
          : <p role="status" className="text-sm text-muted-foreground">Läser in produktkatalogen…</p>
      ) : <BarcodeCamera compact={Boolean(children)} onFrame={(barcode, { showError }) => {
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
      {product && <section aria-labelledby={productTitle} className="my-4 rounded-xl border bg-card p-4">
        <h2 id={productTitle} className="text-lg font-semibold wrap-anywhere">{product.name}</h2>
        {measurements && <p className="text-sm text-muted-foreground">{measurements}</p>}
        {children?.(product, () => {
          setProduct(null);
          requestAnimationFrame(() => done.current?.focus());
        })}
      </section>}
      <div className={children ? "dialog-actions border-t-0" : "dialog-actions"}>
        <Button ref={done} type="button" className="h-11" onClick={onDone}>Klar</Button>
      </div>

      {unknownBarcode && registerKind && <RegisterScannedProduct barcode={unknownBarcode} kind={registerKind}
        onCancel={() => setUnknownBarcode(null)}
        onSave={(registered) => {
          setUnknownBarcode(null);
          if (accepts(registered)) pick(registered);
          else setNotice(rejection(registered));
        }} />}
    </AppDialog>
  );
}
