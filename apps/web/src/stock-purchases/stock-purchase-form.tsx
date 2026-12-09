import { Plus, ScanBarcode, Trash2 } from "lucide-react";
import { useForm, useStore } from "@tanstack/react-form";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { defaultCanPantMinor, isStockPurchaseProduct, type StockPurchase } from "@klokkylen/contracts/stock-purchases";
import type { Product, ProductList } from "@klokkylen/contracts/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { DateTimeField } from "~/shared/ui/date-picker";
import { AppDialog } from "~/shared/ui/dialog";
import { Form } from "~/shared/ui/form";
import { FormInput, FormTextarea } from "~/shared/ui/form-field";
import { decimal, requiredText, wholeNumber } from "~/shared/form-validation";
import { localDateTime, readLocalDateTime, validateLocalDateTime } from "~/shared/date-time";
import { formatPrice } from "~/catalogue/format";
import { ProductScanner } from "~/catalogue/product-scanner";
import { RegisterScannedProduct } from "~/catalogue/register-scanned-product";
import { DraftRenewal } from "~/auth/draft-renewal";
import { useDraftGuard } from "~/stock-records/use-draft-guard";
import { saveStockPurchaseOptions } from "./mutations";
import { amountText, applyStockPurchaseScan, draftLine, findStockPurchaseScan, receiptAmounts, receiptLine } from "./receipt-draft";
import { ProductPicker } from "~/catalogue/product-picker";
import { PurchaseLineEntry, purchasePriceError } from "./purchase-line-entry";

export function StockPurchaseForm({ catalogue, original, initialLiquorBarcode, onCancel, onSave }: {
  catalogue: ProductList;
  original?: StockPurchase;
  initialLiquorBarcode?: string;
  onCancel: () => void;
  onSave: (id: string, arrivedAt: string) => void;
}) {
  const queryClient = useQueryClient();
  const { markDirty, markSaved, discardDialog } = useDraftGuard();
  const [initialArrival] = useState(() => original ? new Date(original.arrivedAt) : new Date());
  const [initialLines] = useState(() => original?.lines.map(draftLine) ?? []);
  const addButton = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [liquorScan, setLiquorScan] = useState<{ barcode: string } | { product: Product } | null>(() => {
    if (!initialLiquorBarcode) return null;
    return findStockPurchaseScan(catalogue.products, initialLiquorBarcode);
  });
  const closeLiquorScan = () => setLiquorScan(null);

  const productsById = new Map(catalogue.products.map((product) => [product.id, product]));
  const stockPurchaseProducts = catalogue.products.filter(isStockPurchaseProduct);
  const originalTotal = original?.receiptTotalMinor ?? null;
  const save = useMutation(saveStockPurchaseOptions(queryClient, original?.id));
  const form = useForm({
    defaultValues: {
      lines: initialLines,
      arrival: localDateTime(initialArrival),
      receiptNote: original?.receiptNote ?? "",
      reason: "",
    },
    listeners: { onChange: markDirty },
    onSubmit: ({ value }) => {
      if (adding || !value.lines.length) return;
      const arrivedAt = readLocalDateTime(value.arrival, "ankomsttid", initialArrival).toISOString();
      const lines = value.lines.map((line) => receiptLine(line, productsById.get(line.productId)?.container === "can").submitted);
      save.mutate({
        arrivedAt, lines, receiptTotalMinor: originalTotal, receiptNote: value.receiptNote,
        revision: original?.revision, reason: value.reason,
      }, { onSuccess: ({ id }) => { markSaved(); onSave(id, arrivedAt); } });
    },
    onSubmitInvalid: ({ formApi, value }) => {
      value.lines.forEach((line, index) => {
        if (formApi.getFieldMeta(`lines[${index}].pantPerCan`)?.errors.length) {
          const details = document.getElementById(`pant-${line.key}`);
          if (details instanceof HTMLDetailsElement) details.open = true;
        }
      });
    },
  });
  const lines = useStore(form.store, (state) => state.values.lines);
  const { amounts, totalPant, recorded } = receiptAmounts(lines.map((draft) => ({
    draft, isCan: productsById.get(draft.productId)?.container === "can",
  })));

  function closeEntry() {
    setAdding(false);
    requestAnimationFrame(() => addButton.current?.focus());
  }

  function purchaseLineFields(product: Product, close: () => void) {
    if (!isStockPurchaseProduct(product)) {
      return <Alert variant="destructive">
        <AlertTitle>{product.name} kan inte läggas till i ett inköp.</AlertTitle>
      </Alert>;
    }
    const line = lines.find((draft) => draft.productId === product.id);
    return <PurchaseLineEntry product={product} line={line} atLimit={!line && lines.length >= 100}
      onEdit={markDirty} onCancel={close} onSave={(product, quantity, unitPrice) => {
        const updated = applyStockPurchaseScan(form.state.values.lines, product.id, quantity, unitPrice);
        if (updated) {
          markDirty();
          form.setFieldValue("lines", updated);
          close();
        }
      }} />;
  }

  const arrivalField = <div className="max-w-xs">
    <form.Field name="arrival" validators={{ onSubmit: ({ value }) => validateLocalDateTime(value, "ankomsttid", initialArrival) }}>
      {(field) => <DateTimeField field={field} label="Ankom" />}
    </form.Field>
  </div>;

  return <>
    <DraftRenewal />
    {discardDialog}
    <div className="mb-4 grid gap-3">
      <div className="flex flex-wrap gap-2 rounded-xl bg-muted/65 p-2">
        <Button ref={addButton} type="button" className="h-11 flex-1" aria-expanded={adding}
          disabled={save.isPending || (!adding && lines.length >= 100)}
          onClick={() => adding ? closeEntry() : setAdding(true)}>
          <Plus aria-hidden="true" /> Lägg till dryck
        </Button>
        <Button type="button" variant="outline" className="h-11 flex-1 bg-card" aria-haspopup="dialog"
          disabled={save.isPending || adding} onClick={() => setScanning(true)}>
          <ScanBarcode aria-hidden="true" /> Skanna
        </Button>
      </div>
      {adding && <PurchaseLineEntry products={stockPurchaseProducts} onCancel={closeEntry}
        onSave={(product, quantity, unitPrice) => {
          if (form.state.values.lines.length >= 100) return;
          markDirty();
          form.pushFieldValue("lines", { ...draftLine(), productId: product.id, quantity, unitPrice });
          closeEntry();
        }} />}
    </div>
    <Form submit={() => form.handleSubmit()}>
      <fieldset disabled={save.isPending || adding} className="grid min-w-0 gap-5">
        <fieldset className="min-w-0">
          <legend className="text-lg font-semibold tracking-tight">Kvittorader</legend>
          {!lines.length && !adding && <p className="mt-2 rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
            Lägg till dryckerna på kvittot.
          </p>}
          <div className={lines.length ? "mt-2 grid gap-3" : undefined}>
            {lines.map((line, index) => {
              const { submitted, pantMinor } = amounts[index]!;
              const net = submitted.netAmountMinor;
              const product = productsById.get(line.productId);
              const unit = product?.container === "can" ? "burk" : product ? "flaska" : "enhet";
              const options = product && product.id === line.original?.productId && !isStockPurchaseProduct(product)
                ? [...stockPurchaseProducts, product] : stockPurchaseProducts;
              return (
                <fieldset key={line.key} className="min-w-0">
                  <legend className="sr-only">Kvittorad {index + 1}</legend>
                  <div className="overflow-hidden rounded-xl border">
                    <div className="flex min-h-11 items-center justify-between border-b bg-muted/55 px-3 sm:px-4">
                      <span aria-hidden="true" className="text-sm font-semibold">Rad {index + 1}</span>
                      <Button type="button" variant="ghost" size="icon" className="size-10"
                        aria-label={`Ta bort kvittorad ${index + 1}`}
                        onClick={() => {
                          markDirty();
                          void form.removeFieldValue("lines", index);
                          requestAnimationFrame(() => addButton.current?.focus());
                        }}>
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                    <div className="grid gap-3 p-3 sm:p-4">
                      <form.Field name={`lines[${index}].productId`}
                        validators={{ onSubmit: ({ value }) => options.some(({ id }) => id === value) ? undefined : "Välj en produkt." }}>
                        {(field) => <ProductPicker registerMissing id={`product-${line.key}`} products={options} field={field}
                          disabled={save.isPending} onChange={(product) => {
                            field.handleChange(product?.id ?? "");
                            form.setFieldValue(`lines[${index}].unitPrice`, amountText(product?.purchasePriceMinor));
                            form.setFieldValue(`lines[${index}].pantPerCan`, "");
                          }} />}
                      </form.Field>
                      <div className="grid grid-cols-[minmax(5rem,1fr)_minmax(0,2fr)] items-start gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                        <form.Field name={`lines[${index}].quantity`} validators={{ onSubmit: ({ value }) => wholeNumber(value, 1, maxStockQuantity) }}>
                          {(field) => <FormInput field={field} label="Antal" control={{ className: "h-11 tabular-nums", inputMode: "numeric", "aria-required": true }} />}
                        </form.Field>
                        <form.Field name={`lines[${index}].unitPrice`} validators={{ onSubmit: ({ value, fieldApi }) => {
                          const currentLine = fieldApi.form.state.values.lines[index]!;
                          return purchasePriceError(value, currentLine.quantity, currentLine);
                        } }}>
                          {(field) => <FormInput field={field} label={`Inköpspris per ${unit} (SEK)`}
                            control={{ inputMode: "decimal", className: "h-11 tabular-nums", "aria-required": true }} />}
                        </form.Field>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        {product?.container === "can" && <details id={`pant-${line.key}`} className="min-w-36 flex-1 text-sm open:basis-full">
                          <summary className="w-fit cursor-pointer font-medium text-primary">
                            Pant
                          </summary>
                          <div className="mt-2 grid gap-3 sm:grid-cols-2">
                            <form.Field name={`lines[${index}].pantPerCan`} validators={{ onSubmit: ({ value }) =>
                              decimal(value, { label: "pant per burk", max: maxStockQuantity / 100 }),
                            }}>
                              {(field) => <FormInput field={field} label="Pant per burk (SEK)" control={{
                                inputMode: "decimal", className: "h-11", placeholder: line.original?.productId === line.productId &&
                                  line.original.pantMinor === null ? "Okänd" : amountText(defaultCanPantMinor),
                              }} />}
                            </form.Field>
                          </div>
                        </details>}
                        <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
                          {Number.isFinite(net) && <span>{formatPrice(net)} exkl. pant</span>}
                          {pantMinor !== null && Number.isFinite(pantMinor) && <span>Pant {formatPrice(pantMinor)}</span>}
                        </div>
                      </div>
                    </div>
                  </div>
                </fieldset>
              );
            })}
          </div>
        </fieldset>
        {original && arrivalField}
        <fieldset className="grid min-w-0 gap-3">
          <legend className="mb-2 text-lg font-semibold tracking-tight">Kvittosumma</legend>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg bg-muted/55 p-3 text-sm tabular-nums sm:max-w-md" aria-live="polite">
            <dt>Inköp exkl. pant</dt><dd className="text-right">{Number.isFinite(recorded) ? formatPrice(recorded - totalPant) : "—"}</dd>
            <dt>Pant</dt><dd className="text-right">{Number.isFinite(totalPant) ? formatPrice(totalPant) : "—"}</dd>
            {originalTotal !== null && <>
              <dt>Tidigare angiven kvittosumma</dt><dd className="text-right">{formatPrice(originalTotal)}</dd>
              <dt>Skillnad mot kvittot</dt><dd className="text-right">{Number.isFinite(recorded) ? formatPrice(originalTotal - recorded) : "—"}</dd>
            </>}
          </dl>
          <form.Field name="receiptNote">
            {(field) => <FormTextarea field={field} label="Kvittoanteckning (valfri)" control={{ maxLength: 1000 }} />}
          </form.Field>
        </fieldset>
        {!original && arrivalField}
        {original && <form.Field name="reason" validators={{ onSubmit: ({ value }) => requiredText(value, "Ange en orsak till korrigeringen.") }}>
          {(field) => <FormTextarea field={field} label="Orsak till korrigering" control={{ "aria-required": true, maxLength: 1000 }} />}
        </form.Field>}
        <div className="dialog-actions">
          {save.error && <Alert variant="destructive" className="w-full">
            <AlertTitle>{save.error.message}</AlertTitle>
          </Alert>}
          <div className="mr-auto text-sm leading-tight tabular-nums max-[479px]:w-full" role="status">
            <span className="mr-2 text-muted-foreground sm:block">Beräknad kvittosumma</span>
            <strong>{Number.isFinite(recorded) ? formatPrice(recorded) : "—"}</strong>
          </div>
          <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Avbryt</Button>
          <Button type="submit" className="h-11" disabled={!lines.length}>{save.isPending ? "Sparar…" : original ? "Spara korrigering" : "Spara inköp"}</Button>
        </div>
      </fieldset>
    </Form>
    {scanning && <ProductScanner registerKind="unit" accepts={isStockPurchaseProduct}
      rejection={(product) => `${product.name} kan inte läggas till i ett inköp.`}
      onDone={() => setScanning(false)}>
      {purchaseLineFields}
    </ProductScanner>}
    {liquorScan && ("barcode" in liquorScan
      ? <RegisterScannedProduct barcode={liquorScan.barcode} kind="liquor"
        onCancel={closeLiquorScan} onSave={(product) => setLiquorScan({ product })} />
      : <AppDialog open onClose={closeLiquorScan} title={liquorScan.product.name}>
        {purchaseLineFields(liquorScan.product, closeLiquorScan)}
      </AppDialog>)}
  </>;
}
