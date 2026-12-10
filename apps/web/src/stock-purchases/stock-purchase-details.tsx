import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ProductList } from "@klokkylen/contracts/catalogue";
import { maxReasonLength } from "@klokkylen/contracts/ledger";
import { recordedReceiptAmount, stockPurchaseUnits, type StockPurchase, type StockPurchaseReceipt } from "@klokkylen/contracts/stock-purchases";
import { ApiError } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { Disclosure } from "~/shared/ui/disclosure";
import { Form } from "~/shared/ui/form";
import { Textarea } from "~/shared/ui/textarea";
import { formatPrice } from "~/catalogue/format";
import { stockPurchaseQuery } from "./api";
import { voidStockPurchaseOptions } from "./mutations";
import { keepStockPurchaseDraft, localDeviceStorage, stockPurchaseDraftFrom } from "./purchase-draft";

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
      {movements.map(({ productId, bottleId, quantity, balanceBefore, balanceAfter, averageCostAfterMinor }, index) => <li key={index}>
        <strong className="wrap-anywhere">{names.get(productId) ?? productId}</strong>
        {/* Liquor moves in ml, one movement per bottle. */}
        <p className="tabular-nums">{balanceBefore} → {balanceAfter}{bottleId ? " ml" : ""} i lager ({quantity > 0 ? "+" : ""}{quantity})
          {" · "}Snittkostnad {formatPrice(averageCostAfterMinor)}{bottleId ? " per ml" : ""}
          {balanceAfter < 0 && <span className="font-medium text-destructive"> · Negativt saldo</span>}</p>
      </li>)}
    </ul>
  </Disclosure>;
}

function VoidStockPurchase({ stockPurchase, redo, onClose, onVoided }: {
  stockPurchase: StockPurchase;
  redo: boolean;
  onClose: () => void;
  onVoided: () => void;
}) {
  const queryClient = useQueryClient();
  const voidPurchase = useMutation(voidStockPurchaseOptions(queryClient));
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  return <AppDialog open centered onClose={onClose} title={redo ? "Makulera och gör om?" : "Makulera inköpet?"}
    description={redo
      ? "Inköpet makuleras och ett nytt formulär öppnas med samma uppgifter. Lagret räknas om från inköpets ankomsttid."
      : "Inköpet ligger kvar, överstruket, men påverkar inte längre lagret. Lagret räknas om från inköpets ankomsttid."}>
    <Form submit={() => {
      if (!reason.trim()) return setMissing(true);
      voidPurchase.mutate({ id: stockPurchase.id, reason }, { onSuccess: onVoided });
    }}>
      <fieldset disabled={voidPurchase.isPending} className="grid gap-3">
        <label className="grid gap-1.5 text-sm font-medium" htmlFor="void-reason">
          Anledning
          <Textarea id="void-reason" value={reason} maxLength={maxReasonLength} aria-required aria-invalid={missing || undefined}
            aria-describedby={missing ? "void-reason-error" : undefined}
            onChange={(event) => { setReason(event.target.value); setMissing(false); }} />
        </label>
        {missing && <p id="void-reason-error" className="text-sm text-destructive">Ange varför inköpet makuleras.</p>}
        {voidPurchase.error && <Alert variant="destructive"><AlertTitle>{voidPurchase.error.message}</AlertTitle></Alert>}
        <div className="dialog-actions">
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>Avbryt</Button>
          <Button type="submit" variant="destructive" className="h-11">
            {voidPurchase.isPending ? "Makulerar…" : redo ? "Makulera och gör om" : "Makulera"}
          </Button>
        </div>
      </fieldset>
    </Form>
  </AppDialog>;
}

/**
 * An Inköp with its receipt and movements. A saved Inköp can be voided, optionally opening a form prefilled with it;
 * a voided one stays visible, struck through, and can be entered again.
 */
export function StockPurchaseDetails({ id, catalogue, inline, onRedo }: {
  inline?: boolean;
  id: string;
  catalogue: ProductList;
  /** Opens the Inköp form, which picks up the prefilled values kept on the device. Without it the details are read-only. */
  onRedo?: () => void;
}) {
  const detail = useQuery(stockPurchaseQuery(id));
  const [voiding, setVoiding] = useState<"void" | "redo" | null>(null);
  if (detail.isPending) return <p role="status" className="text-muted-foreground">Läser in inköp…</p>;
  if (detail.error instanceof ApiError && detail.error.status === 404) return <p role="status">Inköpet finns inte.</p>;
  if (detail.isError) return <Alert variant="destructive">
    <AlertTitle>{detail.error.message}</AlertTitle>
    <Button variant="link" onClick={() => void detail.refetch()}>Försök igen</Button>
  </Alert>;

  const stockPurchase = detail.data;
  const voided = stockPurchase.status === "void";
  function redo() {
    keepStockPurchaseDraft(localDeviceStorage(), stockPurchaseDraftFrom(stockPurchase));
    onRedo?.();
  }
  return (
    <div className="grid gap-4 text-sm">
      {voided && <Alert>
        <AlertTitle>
          Makulerad{stockPurchase.voidedAt && <> <StockPurchaseTime value={stockPurchase.voidedAt} /></>}
          {stockPurchase.voidedBy && ` av ${stockPurchase.voidedBy}`}
        </AlertTitle>
        {stockPurchase.voidReason && <p className="whitespace-pre-wrap wrap-anywhere">Anledning: {stockPurchase.voidReason}</p>}
      </Alert>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">Ankom <StockPurchaseTime value={stockPurchase.effectiveAt} /></p>
        <p className="text-muted-foreground">Sparad <StockPurchaseTime value={stockPurchase.recordedAt} />{stockPurchase.savedBy && ` av ${stockPurchase.savedBy}`}</p>
      </div>
      {stockPurchase.backdatingReason && <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">
        Anledning till sen registrering: {stockPurchase.backdatingReason}
      </p>}
      {stockPurchase.supplier && <p>Leverantör: <strong className="wrap-anywhere">{stockPurchase.supplier.name}</strong></p>}
      <div className={voided ? "line-through decoration-muted-foreground opacity-70" : undefined}>
        <Receipt receipt={stockPurchase} catalogue={catalogue} />
      </div>
      {stockPurchase.movements.length > 0 && <Movements movements={stockPurchase.movements} catalogue={catalogue} inline={inline} />}
      {onRedo && <div className="flex flex-wrap gap-2">
        {voided
          ? <Button type="button" variant="outline" className="h-11" onClick={redo}>Gör om</Button>
          : <>
            <Button type="button" variant="outline" className="h-11" onClick={() => setVoiding("redo")}>Makulera och gör om</Button>
            <Button type="button" variant="ghost" className="h-11" onClick={() => setVoiding("void")}>Makulera</Button>
          </>}
      </div>}
      {voiding && <VoidStockPurchase stockPurchase={stockPurchase} redo={voiding === "redo"} onClose={() => setVoiding(null)}
        onVoided={() => {
          const thenRedo = voiding === "redo";
          setVoiding(null);
          if (thenRedo) redo();
        }} />}
    </div>
  );
}
