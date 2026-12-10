import { ArrowUpRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ProductList } from "@klokkylen/contracts/catalogue";
import { isOutsideCorrectionWindow } from "@klokkylen/contracts/corrections";
import { recordedReceiptAmount, stockPurchaseUnits, type StockPurchase, type StockPurchaseReceipt } from "@klokkylen/contracts/stock-purchases";
import { ApiError } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { AppDialog } from "~/shared/ui/dialog";
import { Button } from "~/shared/ui/button";
import { Disclosure } from "~/shared/ui/disclosure";
import { formatPrice } from "~/catalogue/format";
import { stockPurchaseQuery } from "./api";
import { StockPurchaseForm } from "./stock-purchase-form";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });

function StockPurchaseTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

function ProductLink({ href, productName }: { href: string; productName: string }) {
  const url = URL.parse(href);
  if (url && (url.protocol === "https:" || url.protocol === "http:")) {
    const host = url.hostname.replace(/^www\./, "");
    const name = host === "systembolaget.se" ? "Systembolaget" : host === "ica.se" ? "ICA" : host;
    return (
      <a href={url.href} target="_blank" rel="noreferrer" aria-label={`Visa hos ${name}: ${productName}`}
        className="inline-flex min-h-8 w-fit items-center gap-1 rounded-sm text-primary underline underline-offset-3 wrap-anywhere focus-visible:outline-2 focus-visible:outline-ring">
        Visa hos {name}<ArrowUpRight aria-hidden="true" className="size-3 shrink-0" />
      </a>
    );
  }
  return null;
}

function Receipt({ receipt, catalogue }: { receipt: StockPurchaseReceipt; catalogue: ProductList }) {
  const recorded = recordedReceiptAmount(receipt);
  const receiptAmount = recorded + (receipt.legacyPantMinor ?? 0) - (receipt.legacyReturnedPantMinor ?? 0);
  return (
    <div className="grid gap-2">
      <ul className="divide-y border-y">
        {receipt.lines.map((line, index) => {
          const units = stockPurchaseUnits(line);
          const product = catalogue.products.find(({ id }) => id === line.productId);
          const productName = product?.name ?? line.productId;
          return (
            <li key={index} className="grid gap-1 py-2">
              <div className="flex flex-wrap justify-between gap-x-4"><strong className="wrap-anywhere">{productName}</strong><span>{formatPrice(line.netAmountMinor)}</span></div>
              <p className="text-muted-foreground">
                {line.unitsPerPack === null ? `${units} stycken` : `${line.quantity} × ${line.unitsPerPack} per förpackning (${units} enheter)`}
                {" · "}{formatPrice(line.netAmountMinor / units)} per styck
                {line.pantMinor !== null && ` · Pant ${formatPrice(line.pantMinor)}`}
              </p>
              {line.note && <p className="whitespace-pre-wrap wrap-anywhere">{line.note}</p>}
              {product?.productUrl && <ProductLink href={product.productUrl} productName={productName} />}
            </li>
          );
        })}
      </ul>
      <dl className="grid w-fit grid-cols-[1fr_auto] gap-x-5 gap-y-1 tabular-nums">
        <dt>Summa kvittorader</dt><dd>{formatPrice(recorded)}</dd>
        {receipt.legacyPantMinor !== undefined && <>
          <dt>Separat pant</dt><dd>{formatPrice(receipt.legacyPantMinor)}</dd>
        </>}
        {receipt.legacyReturnedPantMinor !== undefined && <>
          <dt>Returpant</dt><dd>{formatPrice(receipt.legacyReturnedPantMinor)}</dd>
        </>}
        {receipt.receiptTotalMinor !== null && <>
          <dt>Angiven kvittosumma</dt><dd>{formatPrice(receipt.receiptTotalMinor)}</dd>
          <dt>Skillnad mot kvittot</dt><dd>{formatPrice(receipt.receiptTotalMinor - receiptAmount)}</dd>
        </>}
      </dl>
      {receipt.receiptNote && <p className="whitespace-pre-wrap wrap-anywhere">{receipt.receiptNote}</p>}
    </div>
  );
}

function PreviousInventory({ snapshot, catalogue }: {
  snapshot: StockPurchase["audit"][number]["previousInventory"];
  catalogue: ProductList;
}) {
  const names = new Map(catalogue.products.map(({ id, name }) => [id, name]));
  const label = (id: string) => names.get(id) ?? id;

  return <Disclosure label="Tidigare lagerunderlag" summaryClassName="cursor-pointer font-medium">
    {snapshot.values.length > 0 && <ul className="mt-2 grid gap-2">
      {snapshot.values.map(({ productId, at, quantity, purchaseValueMinor, sellingValueMinor }) => <li key={`${productId}-${at}`}>
        <strong>{label(productId)}</strong>{" · "}<StockPurchaseTime value={at} />
        <p>{quantity} i lager · Inköpsvärde {purchaseValueMinor === null ? "—" : formatPrice(purchaseValueMinor)}
          {" · "}Försäljningsvärde {sellingValueMinor === null ? "—" : formatPrice(sellingValueMinor)}</p>
      </li>)}
    </ul>}
    {snapshot.counts.length > 0 && <ul className="mt-2 grid gap-2">
      {snapshot.counts.map(({ productId, countId, countedAt, expectedQuantity, inferredSales, stockAdjustment }) => <li key={`${countId}-${productId}`}>
        <strong>{label(productId)}</strong>{" · "}Inventerad <StockPurchaseTime value={countedAt} />
        <p>Förväntat lager {expectedQuantity ?? "—"} · Uppskattad försäljning {inferredSales} · Lagerjustering {stockAdjustment}</p>
      </li>)}
    </ul>}
  </Disclosure>;
}

export function StockPurchaseDetails({ id, catalogue, onSave, inline }: {
  inline?: boolean;
  id: string;
  catalogue: ProductList;
  onSave?: (id: string, arrivedAt: string) => void;
}) {
  const [original, setOriginal] = useState<StockPurchase | null>(null);
  const detail = useQuery(stockPurchaseQuery(id));
  if (detail.isPending) return <p role="status" className="text-muted-foreground">Läser in inköp…</p>;
  if (detail.error instanceof ApiError && detail.error.status === 404) return <p role="status">Inköpet finns inte.</p>;
  if (detail.isError) return <Alert variant="destructive">
    <AlertTitle>{detail.error.message}</AlertTitle>
    <Button variant="link" onClick={() => void detail.refetch()}>Försök igen</Button>
  </Alert>;

  const stockPurchase = detail.data;
  const locked = isOutsideCorrectionWindow(stockPurchase.arrivedAt);
  const audit = stockPurchase.audit.filter(({ revision, previousInventory }) => revision > 1 || previousInventory.counts.length > 0);
  return (
    <div className="grid gap-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">Ankom <StockPurchaseTime value={stockPurchase.arrivedAt} /></p>
        <p className="text-muted-foreground">Sparad <StockPurchaseTime value={stockPurchase.savedAt} />{stockPurchase.savedBy && ` av ${stockPurchase.savedBy}`}</p>
        {onSave && (locked
          ? <p className="text-muted-foreground">Inköp som är äldre än 30 dagar kan bara visas.</p>
          : <Button variant="outline" size="sm" className="min-h-10" aria-haspopup="dialog" onClick={() => setOriginal(stockPurchase)}>Korrigera inköp</Button>)}
      </div>
      <Receipt receipt={stockPurchase} catalogue={catalogue} />
      {audit.length > 0 && <Disclosure inline={inline} label="Ändringshistorik" summaryClassName="cursor-pointer font-medium">
        <ul className="mt-2 grid gap-4 border-l pl-3">
          {audit.map(({ revision, recordedAt, recordedBy, reason, previousReceipt, previousInventory }) => <li key={revision} className="grid gap-2">
            <div>
              <p>{revision === 1 ? "Inköpet registrerades" : reason}</p>
              <p className="text-muted-foreground"><StockPurchaseTime value={recordedAt} />{recordedBy && ` av ${recordedBy}`}</p>
            </div>
            {previousReceipt && <Disclosure label="Tidigare kvitto" summaryClassName="cursor-pointer font-medium">
              <p className="my-2">Ankom <StockPurchaseTime value={previousReceipt.arrivedAt} /></p>
              <Receipt receipt={previousReceipt} catalogue={catalogue} />
            </Disclosure>}
            {(previousInventory.values.length > 0 || previousInventory.counts.length > 0) &&
              <PreviousInventory snapshot={previousInventory} catalogue={catalogue} />}
          </li>)}
        </ul>
      </Disclosure>}
      <AppDialog open={original !== null} onClose={() => setOriginal(null)}
        title="Korrigera inköp" wide>
        {original && onSave && <StockPurchaseForm catalogue={catalogue} original={original}
          onCancel={() => setOriginal(null)} onSave={(saved, at) => { setOriginal(null); onSave(saved, at); }} />}
      </AppDialog>
    </div>
  );
}
