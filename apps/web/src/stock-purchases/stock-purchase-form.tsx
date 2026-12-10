import { Plus, ScanBarcode, Trash2 } from "lucide-react";
import { useForm, useStore } from "@tanstack/react-form";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { maxReasonLength, needsBackdatingReason } from "@klokkylen/contracts/ledger";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { defaultCanPantMinor, isStockPurchaseProduct, stockPurchaseUnits } from "@klokkylen/contracts/stock-purchases";
import type { Product, ProductList } from "@klokkylen/contracts/catalogue";
import { maxSupplierNameLength, supplierChoice } from "@klokkylen/contracts/suppliers";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { DateTimeField } from "~/shared/ui/date-picker";
import { AppDialog } from "~/shared/ui/dialog";
import { Form } from "~/shared/ui/form";
import { FormInput, FormTextarea } from "~/shared/ui/form-field";
import { decimal, wholeNumber } from "~/shared/form-validation";
import { localDateTime, readLocalDateTime, validateLocalDateTime } from "~/shared/date-time";
import { formatPrice } from "~/catalogue/format";
import { ProductScanner } from "~/catalogue/product-scanner";
import { RegisterScannedProduct } from "~/catalogue/register-scanned-product";
import { suppliersQuery } from "~/suppliers/api";
import { saveStockPurchaseOptions } from "./mutations";
import {
  discardStockPurchaseDraft, keepStockPurchaseDraft, localDeviceStorage, readStockPurchaseDraft, type StockPurchaseDraft,
} from "./purchase-draft";
import {
  amountText, applyStockPurchaseScan, draftLine, findStockPurchaseScan, minorAmount, receiptAmounts, receiptLine,
} from "./receipt-draft";
import { ProductPicker } from "~/catalogue/product-picker";
import { PurchaseLineEntry, purchasePriceError } from "./purchase-line-entry";

export function StockPurchaseForm({ catalogue, initialLiquorBarcode, onCancel, onSave }: {
  catalogue: ProductList;
  initialLiquorBarcode?: string;
  onCancel: () => void;
  onSave: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [storage] = useState(localDeviceStorage);
  const [storedDraft] = useState(() => readStockPurchaseDraft(storage));
  const [restored, setRestored] = useState(storedDraft !== null);
  const [initialArrival] = useState(() => new Date());
  const originalArrival = (effectiveAt: string | undefined) => effectiveAt ? new Date(effectiveAt) : initialArrival;
  const emptyDraft = (): StockPurchaseDraft => ({
    lines: [], arrival: localDateTime(initialArrival), supplier: "", receiptTotal: "", receiptPant: "", returnedPant: "", receiptNote: "",
    backdatingReason: "",
  });
  const [defaultValues] = useState(() => storedDraft ?? emptyDraft());
  const pristine = useRef(JSON.stringify(defaultValues));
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
  const save = useMutation(saveStockPurchaseOptions(queryClient));
  const suppliers = useQuery(suppliersQuery);
  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => {
      if (adding || !value.lines.length) return;
      const effectiveAt = readLocalDateTime(value.arrival, "ankomsttid", originalArrival(value.originalEffectiveAt));
      const pantMinor = minorAmount(value.receiptPant);
      const lines = value.lines.map((line) => receiptLine(line, productsById.get(line.productId)?.container === "can", pantMinor).submitted);
      save.mutate({
        effectiveAt: effectiveAt.toISOString(), supplier: supplierChoice(value.supplier, suppliers.data ?? []), lines,
        receiptTotalMinor: minorAmount(value.receiptTotal, true), note: value.receiptNote || null,
        pantMinor, returnedPantMinor: minorAmount(value.returnedPant) ?? 0,
        backdatingReason: needsBackdatingReason(effectiveAt, new Date()) ? value.backdatingReason.trim() || null : null,
      }, { onSuccess: ({ id }) => { discardStockPurchaseDraft(storage); onSave(id); } });
    },
    onSubmitInvalid: ({ formApi, value }) => {
      value.lines.forEach((line, index) => {
        if ((["pantPerCan", "unitsPerPack", "exactNet"] as const).some((field) =>
          formApi.getFieldMeta(`lines[${index}].${field}`)?.errors.length)) {
          const details = document.getElementById(`receipt-line-${line.key}`);
          if (details instanceof HTMLDetailsElement) details.open = true;
        }
      });
    },
  });
  const values = useStore(form.store, (state) => state.values);
  const { lines, receiptTotal, receiptPant, returnedPant, arrival, originalEffectiveAt } = values;
  // The unfinished form is kept on this device until it is saved or cleared, so a reload or closed tab loses nothing.
  useEffect(() => {
    if (!save.isSuccess && JSON.stringify(values) !== pristine.current) keepStockPurchaseDraft(storage, values);
  }, [save.isSuccess, storage, values]);
  const backdated = (() => {
    try {
      return needsBackdatingReason(readLocalDateTime(arrival, "ankomsttid", originalArrival(originalEffectiveAt)), new Date());
    } catch {
      return false;
    }
  })();

  function clearForm() {
    discardStockPurchaseDraft(storage);
    const empty = emptyDraft();
    pristine.current = JSON.stringify(empty);
    form.reset(empty);
    setRestored(false);
    closeEntry();
  }
  const total = minorAmount(receiptTotal, true);
  const headerPant = minorAmount(receiptPant);
  const pantCredit = minorAmount(returnedPant) ?? 0;
  const { amounts, totalPant, recorded } = receiptAmounts(lines.map((draft) => ({
    draft, isCan: productsById.get(draft.productId)?.container === "can",
  })), headerPant);
  const receiptAmount = recorded + (headerPant ?? 0) - pantCredit;

  function closeEntry() {
    setAdding(false);
    requestAnimationFrame(() => addButton.current?.focus());
  }

  function purchaseLineFields(product: Product, close: () => void) {
    if (!isStockPurchaseProduct(product)) {
      return <Alert variant="destructive">
        <AlertTitle>{product.kind === "liquor"
          ? `Ange flaskans volym för ${product.name} i produktkatalogen först.`
          : `${product.name} kan inte läggas till i ett inköp.`}</AlertTitle>
      </Alert>;
    }
    const line = lines.find((draft) => draft.productId === product.id);
    return <PurchaseLineEntry product={product} line={line} atLimit={!line && lines.length >= 100}
      onCancel={close} onSave={(product, quantity, unitPrice, exactNet) => {
        const updated = applyStockPurchaseScan(form.state.values.lines, product.id, quantity, unitPrice, exactNet);
        if (updated) {
          form.setFieldValue("lines", updated);
          close();
        }
      }} />;
  }

  const arrivalField = <div className="grid gap-3 sm:grid-cols-2">
    <div className="max-w-xs">
      <form.Field name="arrival" validators={{ onSubmit: ({ value }) => validateLocalDateTime(value, "ankomsttid", originalArrival(originalEffectiveAt)) }}>
        {(field) => <DateTimeField field={field} label="Ankom" />}
      </form.Field>
    </div>
    {backdated && <form.Field name="backdatingReason" validators={{ onSubmit: ({ value }) =>
      value.trim() ? undefined : "Ange varför inköpet registreras mer än 7 dagar i efterhand.",
    }}>
      {(field) => <FormInput field={field} label="Anledning till sen registrering"
        control={{ className: "h-11", maxLength: maxReasonLength, "aria-required": true }} />}
    </form.Field>}
  </div>;

  const supplierField = <div className="max-w-xs">
    <form.Field name="supplier">
      {(field) => <FormInput field={field} label="Leverantör (valfri)" control={{
        list: "supplier-options", maxLength: maxSupplierNameLength, autoComplete: "off", className: "h-11",
        placeholder: "Välj eller skriv en ny",
      }} />}
    </form.Field>
    <datalist id="supplier-options">
      {suppliers.data?.map(({ id, name }) => <option key={id} value={name} />)}
    </datalist>
  </div>;

  return <>
    {restored && <Alert className="mb-4">
      <AlertTitle>Ett osparat inköp har återställts från den här enheten.</AlertTitle>
      <Button type="button" variant="link" className="w-fit px-0" onClick={clearForm}>Rensa formuläret</Button>
    </Alert>}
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
        onSave={(product, quantity, unitPrice, exactNet) => {
          if (form.state.values.lines.length >= 100) return;
          form.pushFieldValue("lines", { ...draftLine(), productId: product.id, quantity, unitPrice, exactNet });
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
              const options = stockPurchaseProducts;
              return (
                <fieldset key={line.key} className="min-w-0">
                  <legend className="sr-only">Kvittorad {index + 1}</legend>
                  <div className="overflow-hidden rounded-xl border">
                    <div className="flex min-h-11 items-center justify-between border-b bg-muted/55 px-3 sm:px-4">
                      <span aria-hidden="true" className="text-sm font-semibold">Rad {index + 1}</span>
                      <Button type="button" variant="ghost" size="icon" className="size-10"
                        aria-label={`Ta bort kvittorad ${index + 1}`}
                        onClick={() => {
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
                            const productId = product?.id ?? "";
                            if (productId === field.state.value) return;
                            field.handleChange(productId);
                            form.setFieldValue(`lines[${index}].unitPrice`, amountText(product?.purchasePriceMinor));
                            form.setFieldValue(`lines[${index}].exactNet`, "");
                            form.setFieldValue(`lines[${index}].pantPerCan`, "");
                            form.setFieldValue(`lines[${index}].note`, "");
                          }} />}
                      </form.Field>
                      <div className="grid grid-cols-[minmax(5rem,1fr)_minmax(0,2fr)] items-start gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                        <form.Field name={`lines[${index}].quantity`} validators={{ onSubmit: ({ value }) => wholeNumber(value, 1, maxStockQuantity) }}>
                          {(field) => <FormInput field={field} label={line.unitsPerPack ? "Antal förpackningar" : "Antal"}
                            control={{ className: "h-11 tabular-nums", inputMode: "numeric", "aria-required": true }} />}
                        </form.Field>
                        {!line.exactNet.trim() && <form.Field name={`lines[${index}].unitPrice`} validators={{ onSubmit: ({ value, fieldApi }) => {
                          const currentLine = fieldApi.form.state.values.lines[index]!;
                          return purchasePriceError(value, currentLine.quantity, currentLine);
                        } }}>
                          {(field) => <FormInput field={field} label={`Inköpspris per ${unit}, exkl. pant (SEK)`}
                            control={{ inputMode: "decimal", className: "h-11 tabular-nums", "aria-required": true }} />}
                        </form.Field>}
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <details id={`receipt-line-${line.key}`} className="min-w-36 flex-1 text-sm open:basis-full">
                          <summary className="w-fit cursor-pointer font-medium text-primary">
                            Raddetaljer
                          </summary>
                          <div className="mt-2 grid gap-3 sm:grid-cols-2">
                            <form.Field name={`lines[${index}].unitsPerPack`} validators={{ onSubmit: ({ value, fieldApi }) => {
                              const error = wholeNumber(value, 1, maxStockQuantity, false);
                              const draft = fieldApi.form.state.values.lines[index]!;
                              if (error) return error;
                              if (stockPurchaseUnits({ quantity: Number(draft.quantity), unitsPerPack: Number(value) || null }) > maxStockQuantity) {
                                return "Antalet enheter på raden är för högt.";
                              }
                            } }}>
                              {(field) => <FormInput field={field} label="Enheter per förpackning" control={{
                                inputMode: "numeric", className: "h-11", placeholder: "Lämna tomt för styck",
                              }} />}
                            </form.Field>
                            <form.Field name={`lines[${index}].exactNet`} validators={{ onSubmit: ({ value }) =>
                              decimal(value, { label: "ett radbelopp", max: maxStockQuantity / 100 }),
                            }}>
                              {(field) => <FormInput field={field} label="Exakt radbelopp exkl. pant (SEK)" control={{
                                inputMode: "decimal", className: "h-11", placeholder: "Använd inköpspriset",
                              }} />}
                            </form.Field>
                            {product?.container === "can" && <form.Field name={`lines[${index}].pantPerCan`} validators={{ onSubmit: ({ value, fieldApi }) => {
                              const error = decimal(value, { label: "pant per burk", max: maxStockQuantity / 100 });
                              if (error) return error;
                              const draft = fieldApi.form.state.values.lines[index]!;
                              const { pantMinor } = receiptLine(draft, true, minorAmount(fieldApi.form.state.values.receiptPant));
                              if (pantMinor !== null && pantMinor > maxStockQuantity) return "Pantbeloppet på raden är för högt.";
                            },
                            }}>
                              {(field) => <FormInput field={field} label="Pant per burk (SEK)" control={{
                                inputMode: "decimal", className: "h-11", placeholder: amountText(headerPant === null ? defaultCanPantMinor : 0),
                              }} />}
                            </form.Field>}
                            <form.Field name={`lines[${index}].note`}>
                              {(field) => <FormInput field={field} label="Radanteckning (valfri)" control={{ maxLength: 1000 }} />}
                            </form.Field>
                          </div>
                        </details>
                        <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
                          {submitted.unitsPerPack !== null && Number.isFinite(stockPurchaseUnits(submitted)) &&
                            <span>{stockPurchaseUnits(submitted)} enheter</span>}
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
        <fieldset className="grid min-w-0 gap-3">
          <legend className="mb-2 text-lg font-semibold tracking-tight">Kvittosumma</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <form.Field name="receiptTotal" validators={{ onSubmit: ({ value }) => {
              const minor = minorAmount(value, true);
              if (minor !== null && (!Number.isFinite(minor) || minor < -maxStockQuantity - 1 || minor > maxStockQuantity)) {
                return "Ange en giltig kvittosumma med högst två decimaler.";
              }
            } }}>
              {(field) => <FormInput field={field} label="Angiven kvittosumma (SEK)" control={{ className: "h-11" }} />}
            </form.Field>
            <form.Field name="receiptPant" validators={{ onSubmit: ({ value }) =>
              decimal(value, { label: "separat pant", max: maxStockQuantity / 100 }),
            }}>
              {(field) => <FormInput field={field} label="Separat pant (SEK)"
                control={{ inputMode: "decimal", className: "h-11" }} />}
            </form.Field>
            <form.Field name="returnedPant" validators={{ onSubmit: ({ value }) =>
              decimal(value, { label: "returpant", max: maxStockQuantity / 100 }),
            }}>
              {(field) => <FormInput field={field} label="Returpant (SEK)"
                control={{ inputMode: "decimal", className: "h-11" }} />}
            </form.Field>
          </div>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg bg-muted/55 p-3 text-sm tabular-nums sm:max-w-md" aria-live="polite">
            <dt>Inköp exkl. pant</dt><dd className="text-right">{Number.isFinite(recorded) ? formatPrice(recorded - totalPant) : "—"}</dd>
            <dt>Pant på raderna</dt><dd className="text-right">{Number.isFinite(totalPant) ? formatPrice(totalPant) : "—"}</dd>
            {total !== null && Number.isFinite(total) && <>
              <dt>Skillnad mot kvittot</dt><dd className="text-right">{Number.isFinite(receiptAmount) ? formatPrice(total - receiptAmount) : "—"}</dd>
            </>}
          </dl>
          <form.Field name="receiptNote">
            {(field) => <FormTextarea field={field} label="Kvittoanteckning (valfri)" control={{ maxLength: 1000 }} />}
          </form.Field>
        </fieldset>
        {supplierField}
        {arrivalField}
        <div className="dialog-actions">
          {save.error && <Alert variant="destructive" className="w-full">
            <AlertTitle>{save.error.message}</AlertTitle>
          </Alert>}
          <div className="mr-auto text-sm leading-tight tabular-nums max-[479px]:w-full" role="status">
            <span className="mr-2 text-muted-foreground sm:block">Beräknad kvittosumma</span>
            <strong>{Number.isFinite(receiptAmount) ? formatPrice(receiptAmount) : "—"}</strong>
          </div>
          {!restored && JSON.stringify(values) !== pristine.current &&
            <Button type="button" variant="ghost" className="h-11" onClick={clearForm}>Rensa</Button>}
          <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Stäng</Button>
          <Button type="submit" className="h-11" disabled={!lines.length}>{save.isPending ? "Sparar…" : "Spara inköp"}</Button>
        </div>
      </fieldset>
    </Form>
    {scanning && <ProductScanner registerKind="unit" accepts={isStockPurchaseProduct}
      rejection={(product) => product.kind === "liquor"
        ? `Ange flaskans volym för ${product.name} i produktkatalogen först.`
        : `${product.name} kan inte läggas till i ett inköp.`}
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
