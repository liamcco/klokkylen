import { Plus, ScanBarcode, Trash2 } from "lucide-react";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { maxStockQuantity } from "../../../../shared/stock-counts";
import { canPant, defaultCanPantMinor, isStockPurchaseProduct, recordedReceiptAmount, stockPurchaseUnits, type StockPurchase } from "../../../../shared/stock-purchases";
import type { Product, ProductList } from "../../../../shared/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { DateTimeField } from "~/shared/ui/date-picker";
import { AppDialog } from "~/shared/ui/dialog";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { Textarea } from "~/shared/ui/textarea";
import { localDateTime, readLocalDateTime } from "~/shared/date-time";
import { jsonRequest } from "~/shared/api";
import { formatPrice } from "../catalogue/format";
import { ProductScanner, ScannedProductActions } from "../catalogue/product-scanner";
import { RegisterScannedProduct } from "../catalogue/register-scanned-product";
import { refreshStock } from "../stock-counts/api";
import { stockPurchaseRequest } from "./api";
import { StockPurchaseProductPicker } from "./stock-purchase-product-picker";

type LineDraft = {
  key: string;
  original?: StockPurchase["lines"][number];
  productId: string;
  quantity: string;
  unitPrice: string;
  pantPerCan: string;
};

function amountText(minor: number | null | undefined) {
  return minor == null ? "" : (minor / 100).toFixed(2).replace(".", ",");
}

function draftLine(original?: StockPurchase["lines"][number]): LineDraft {
  const units = original ? stockPurchaseUnits(original) : 1;
  const price = original && Math.round(original.netAmountMinor / units);
  const pant = original?.pantMinor != null ? original.pantMinor / units : defaultCanPantMinor;
  return {
    key: crypto.randomUUID(),
    original,
    productId: original?.productId ?? "",
    quantity: String(units),
    unitPrice: amountText(price),
    pantPerCan: amountText(pant === defaultCanPantMinor ? null : pant),
  };
}

function minorAmount(text: string) {
  const value = text.trim().replace(",", ".");
  if (!value) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return NaN;
  return Math.round(Number(value) * 100);
}

function receiptLine(draft: LineDraft, isCan: boolean) {
  const quantity = Number(draft.quantity);
  const unitPrice = minorAmount(draft.unitPrice) ?? NaN;
  const original = draft.original;
  const originalUnits = original && stockPurchaseUnits(original);
  const sameProduct = original?.productId === draft.productId;
  const sameQuantity = sameProduct && quantity === originalUnits;
  const samePrice = original && sameProduct && unitPrice === Math.round(original.netAmountMinor / stockPurchaseUnits(original));

  return {
    id: original?.id ?? null,
    productId: draft.productId,
    // Keep pack breakdown and exact net amounts from saved receipts when their values stay the same.
    quantity: original && sameQuantity ? original.quantity : quantity,
    unitsPerPack: sameQuantity ? original?.unitsPerPack ?? null : null,
    netAmountMinor: samePrice && sameQuantity ? original.netAmountMinor : quantity * unitPrice,
    purchasePriceMinor: samePrice ? undefined : unitPrice,
    pantPerCanMinor: isCan ? minorAmount(draft.pantPerCan) : null,
    note: sameProduct ? original.note : null,
  };
}

export function StockPurchaseForm({ catalogue, original, initialLiquorBarcode, onCancel, onSave }: {
  catalogue: ProductList;
  original?: StockPurchase;
  initialLiquorBarcode?: string;
  onCancel: () => void;
  onSave: (id: string, arrivedAt: string) => void;
}) {
  const queryClient = useQueryClient();
  const [initialArrival] = useState(() => original ? new Date(original.arrivedAt) : new Date());
  const [lines, setLines] = useState(() => original?.lines.map(draftLine) ?? [draftLine()]);
  const [receiptNote, setReceiptNote] = useState(original?.receiptNote ?? "");
  const [reason, setReason] = useState("");
  const [scanning, setScanning] = useState(false);
  const [liquorScan, setLiquorScan] = useState<{ barcode: string } | { product: Product } | null>(() => {
    if (!initialLiquorBarcode) return null;
    const product = catalogue.products.find(({ barcodes }) => barcodes.includes(initialLiquorBarcode));
    return product ? { product } : { barcode: initialLiquorBarcode };
  });
  const closeLiquorScan = () => setLiquorScan(null);

  function updateLine(key: string, changes: Partial<LineDraft>) {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...changes } : line));
  }

  const productsById = new Map(catalogue.products.map((product) => [product.id, product]));
  const stockPurchaseProducts = catalogue.products.filter(isStockPurchaseProduct);
  const lineAmounts = lines.map((line) => receiptLine(line, productsById.get(line.productId)?.container === "can"));
  const previewLines = lineAmounts.map((line) => ({
    ...line,
    pantMinor: productsById.get(line.productId)?.container === "can"
      ? canPant(line, line.pantPerCanMinor ?? defaultCanPantMinor) : null,
  }));
  const totalPant = previewLines.reduce((sum, line) => sum + (line.pantMinor ?? 0), 0);
  const recorded = recordedReceiptAmount({ lines: previewLines });
  const originalTotal = original?.receiptTotalMinor ?? null;

  function chooseProduct(key: string, product: Product | undefined) {
    updateLine(key, {
      productId: product?.id ?? "",
      unitPrice: amountText(product?.purchasePriceMinor),
      pantPerCan: "",
    });
  }

  const blankFirstLine = lines.length === 1 && lines[0]!.quantity === "1"
    && !lines[0]!.productId && !lines[0]!.unitPrice;

  function applyScan(product: Product, quantity: string, unitPrice: string) {
    const existing = lines.find((line) => line.productId === product.id);
    if (existing) {
      updateLine(existing.key, { quantity, unitPrice });
      return true;
    }
    if (lines.length >= 100) return false;
    const line = { ...draftLine(), productId: product.id, quantity, unitPrice };
    setLines(blankFirstLine ? [line] : [...lines, line]);
    return true;
  }

  const save = useMutation({
    mutationFn: async (arrival: string) => {
      const date = readLocalDateTime(arrival, "ankomsttid", initialArrival);
      if (lineAmounts.some((line) => !Number.isFinite(line.netAmountMinor))) {
        throw new Error("Ange inköpspris med högst två decimaler på varje rad.");
      }
      if (lineAmounts.some(({ netAmountMinor }) => netAmountMinor > maxStockQuantity)) {
        throw new Error("Radbeloppet är för högt.");
      }
      if (!Number.isFinite(recorded)) {
        throw new Error("Ange pant med högst två decimaler.");
      }
      if (lines.some(({ productId }) => !productId)) throw new Error("Välj en produkt på varje kvittorad.");
      const arrivedAt = date.toISOString();
      const { id } = await stockPurchaseRequest<{ id: string }>(original ? `/${original.id}/corrections` : "", jsonRequest("POST", {
        arrivedAt, lines: lineAmounts, receiptTotalMinor: originalTotal, receiptNote,
        revision: original?.revision, reason,
      }));
      return { id, arrivedAt };
    },
    onSuccess: async ({ id, arrivedAt }) => {
      await Promise.all([refreshStock(queryClient), queryClient.invalidateQueries({ queryKey: ["stock-purchases"] })]);
      onSave(id, arrivedAt);
    },
  });

  function addLine() {
    const line = draftLine();
    setLines((current) => [...current, line]);
    requestAnimationFrame(() => document.getElementById(`product-${line.key}`)?.focus());
  }

  function purchaseLineFields(product: Product, close: () => void) {
    if (!isStockPurchaseProduct(product)) {
      return <Alert variant="destructive">
        <AlertTitle>{product.name} kan inte läggas till i ett inköp.</AlertTitle>
      </Alert>;
    }
    const line = lines.find((draft) => draft.productId === product.id);
    const atLimit = !line && lines.length >= 100;
    return <form className="mt-4 grid grid-cols-[minmax(5rem,1fr)_minmax(0,2fr)] items-end gap-x-3 gap-y-2" onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const quantity = String(data.get("quantity"));
      const unitPrice = String(data.get("unitPrice"));
      const amount = minorAmount(unitPrice);
      const priceInput = form.elements.namedItem("unitPrice");
      if (priceInput instanceof HTMLInputElement &&
          (amount === null || !Number.isFinite(amount))) {
        priceInput.setCustomValidity("Ange ett giltigt inköpspris med högst två decimaler.");
        priceInput.reportValidity();
        return;
      }
      if (applyScan(product, quantity, unitPrice)) close();
    }}>
      <Label className="grid gap-2">Antal
        <Input name="quantity" type="number" className="h-11 tabular-nums" inputMode="numeric" required
          min={1} max={maxStockQuantity} defaultValue={line?.quantity ?? ""} />
      </Label>
      <Label className="grid gap-2">Inköpspris per {product.container === "can" ? "burk" : "flaska"} (SEK)
        <Input name="unitPrice" inputMode="decimal" className="h-11 tabular-nums" required
          defaultValue={line?.unitPrice ?? amountText(product.purchasePriceMinor)}
          onChange={(event) => event.currentTarget.setCustomValidity("")} />
      </Label>
      {atLimit && <Alert variant="destructive" className="col-span-2">
        <AlertTitle>Inköpet kan innehålla högst 100 kvittorader.</AlertTitle>
      </Alert>}
      <div className="col-span-2"><ScannedProductActions disabled={atLimit} /></div>
    </form>;
  }

  return <>
    <form onSubmit={(event) => {
      event.preventDefault();
      save.mutate(String(new FormData(event.currentTarget).get("arrival")));
    }}>
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-5">
        <div className="max-w-xs">
          <DateTimeField name="arrival" label="Ankom" defaultValue={localDateTime(initialArrival)} />
        </div>
        <fieldset className="min-w-0">
          <legend className="text-lg font-semibold tracking-tight">Kvittorader</legend>
          <div className="mt-2 grid gap-3">
            {lines.map((line, index) => {
              const amounts = previewLines[index]!;
              const net = amounts.netAmountMinor;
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
                      {lines.length > 1 && <Button type="button" variant="ghost" size="icon" className="size-10"
                        aria-label={`Ta bort kvittorad ${index + 1}`}
                        onClick={() => setLines((current) => current.filter(({ key }) => key !== line.key))}>
                        <Trash2 aria-hidden="true" />
                      </Button>}
                    </div>
                    <div className="grid gap-3 p-3 sm:p-4">
                      <StockPurchaseProductPicker id={`product-${line.key}`} products={options} productId={line.productId}
                        disabled={save.isPending} onChange={(product) => chooseProduct(line.key, product ?? undefined)} />
                      <div className="grid grid-cols-[minmax(5rem,1fr)_minmax(0,2fr)] items-end gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                        <Label className="grid gap-2">Antal
                          <Input type="number" className="h-11 tabular-nums" inputMode="numeric" required min={1} max={maxStockQuantity}
                            value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} />
                        </Label>
                        <Label className="grid gap-2">Inköpspris per {unit} (SEK)
                          <Input inputMode="decimal" className="h-11 tabular-nums" required value={line.unitPrice}
                            onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })} />
                        </Label>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        {amounts.pantMinor !== null && <details className="min-w-36 flex-1 text-sm open:basis-full">
                          <summary className="w-fit cursor-pointer font-medium text-primary">
                            Pant
                          </summary>
                          <div className="mt-2 grid gap-3 sm:grid-cols-2">
                            <Label className="grid gap-2">Pant per burk (SEK)
                              <Input inputMode="decimal" className="h-11" placeholder={(defaultCanPantMinor / 100).toFixed(2)}
                                value={line.pantPerCan} onChange={(event) => updateLine(line.key, { pantPerCan: event.target.value })} />
                            </Label>
                          </div>
                        </details>}
                        <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
                          {Number.isFinite(net) && <span>{formatPrice(net)} exkl. pant</span>}
                          {amounts.pantMinor !== null && Number.isFinite(amounts.pantMinor) && <span>Pant {formatPrice(amounts.pantMinor)}</span>}
                        </div>
                      </div>
                    </div>
                  </div>
                </fieldset>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-11 max-sm:flex-1" disabled={lines.length >= 100} onClick={addLine}>
              <Plus aria-hidden="true" /> Lägg till kvittorad
            </Button>
            <Button type="button" variant="outline" className="h-11 max-sm:flex-1" aria-haspopup="dialog"
              onClick={() => setScanning(true)}>
              <ScanBarcode aria-hidden="true" /> Skanningsläge
            </Button>
          </div>
        </fieldset>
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
          <Label className="grid gap-2">Kvittoanteckning (valfri)
            <Textarea maxLength={1000} value={receiptNote} onChange={(event) => setReceiptNote(event.target.value)} />
          </Label>
        </fieldset>
        {original && <Label className="grid gap-2">Orsak till korrigering
          <Textarea required maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Label>}
        <div className="dialog-actions">
          {save.error && <Alert variant="destructive" className="w-full"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
          <div className="mr-auto text-sm leading-tight tabular-nums max-[479px]:w-full" role="status">
            <span className="mr-2 text-muted-foreground sm:block">Beräknad kvittosumma</span>
            <strong>{Number.isFinite(recorded) ? formatPrice(recorded) : "—"}</strong>
          </div>
          <Button type="button" variant="outline" className="h-11" onClick={onCancel}>Avbryt</Button>
          <Button type="submit" className="h-11">{save.isPending ? "Sparar…" : original ? "Spara korrigering" : "Spara inköp"}</Button>
        </div>
      </fieldset>
    </form>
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
