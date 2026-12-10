import { ArrowUpRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { ProductList } from "@klokkylen/contracts/catalogue";
import { recordedReceiptAmount, stockPurchaseUnits, type StockPurchase, type StockPurchaseReceipt } from "@klokkylen/contracts/stock-purchases";
import { ApiError } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Disclosure } from "~/shared/ui/disclosure";
import { formatPrice } from "~/catalogue/format";
import { stockPurchaseQuery } from "./api";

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
  const receiptAmount = recorded + (receipt.pantMinor ?? 0) - receipt.returnedPantMinor;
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
        {receipt.pantMinor !== null && <>
          <dt>Separat pant</dt><dd>{formatPrice(receipt.pantMinor)}</dd>
        </>}
        {receipt.returnedPantMinor > 0 && <>
          <dt>Returpant</dt><dd>{formatPrice(receipt.returnedPantMinor)}</dd>
        </>}
        {receipt.receiptTotalMinor !== null && <>
          <dt>Angiven kvittosumma</dt><dd>{formatPrice(receipt.receiptTotalMinor)}</dd>
          <dt>Skillnad mot kvittot</dt><dd>{formatPrice(receipt.receiptTotalMinor - receiptAmount)}</dd>
        </>}
      </dl>
      {receipt.note && <p className="whitespace-pre-wrap wrap-anywhere">{receipt.note}</p>}
    </div>
  );
}

function Movements({ movements, catalogue, inline }: {
  movements: StockPurchase["movements"];
  catalogue: ProductList;
  inline?: boolean;
}) {
  const names = new Map(catalogue.products.map(({ id, name }) => [id, name]));
  return <Disclosure inline={inline} label="Lagersaldo" summaryClassName="cursor-pointer font-medium">
    <ul className="mt-2 grid gap-2">
      {movements.map(({ productId, quantity, balanceBefore, balanceAfter, averageCostAfterMinor }, index) => <li key={index}>
        <strong className="wrap-anywhere">{names.get(productId) ?? productId}</strong>
        <p className="tabular-nums">{balanceBefore} → {balanceAfter} i lager ({quantity > 0 ? "+" : ""}{quantity})
          {" · "}Snittkostnad {formatPrice(averageCostAfterMinor)}</p>
      </li>)}
    </ul>
  </Disclosure>;
}

export function StockPurchaseDetails({ id, catalogue, inline }: {
  inline?: boolean;
  id: string;
  catalogue: ProductList;
}) {
  const detail = useQuery(stockPurchaseQuery(id));
  if (detail.isPending) return <p role="status" className="text-muted-foreground">Läser in inköp…</p>;
  if (detail.error instanceof ApiError && detail.error.status === 404) return <p role="status">Inköpet finns inte.</p>;
  if (detail.isError) return <Alert variant="destructive">
    <AlertTitle>{detail.error.message}</AlertTitle>
    <Button variant="link" onClick={() => void detail.refetch()}>Försök igen</Button>
  </Alert>;

  const stockPurchase = detail.data;
  return (
    <div className="grid gap-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">Ankom <StockPurchaseTime value={stockPurchase.effectiveAt} /></p>
        <p className="text-muted-foreground">Sparad <StockPurchaseTime value={stockPurchase.recordedAt} />{stockPurchase.savedBy && ` av ${stockPurchase.savedBy}`}</p>
      </div>
      {stockPurchase.supplier && <p>Leverantör: <strong className="wrap-anywhere">{stockPurchase.supplier.name}</strong></p>}
      <Receipt receipt={stockPurchase} catalogue={catalogue} />
      {stockPurchase.movements.length > 0 && <Movements movements={stockPurchase.movements} catalogue={catalogue} inline={inline} />}
    </div>
  );
}
