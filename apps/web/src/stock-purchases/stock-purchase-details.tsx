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
import {
  Facts, MovementList, MovementsDisclosure, Row, Rows, SectionHeading, Time, VoidedNotice, type MovementView,
} from "~/records/detail-ui";
import { Form } from "~/shared/ui/form";
import { Textarea } from "~/shared/ui/textarea";
import { formatPrice } from "~/catalogue/format";
import { stockPurchaseQuery } from "./api";
import { voidStockPurchaseOptions } from "./mutations";
import { keepStockPurchaseDraft, localDeviceStorage, stockPurchaseDraftFrom } from "./purchase-draft";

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

function Receipt({ receipt, catalogue, voided }: { receipt: StockPurchaseReceipt; catalogue: ProductList; voided: boolean }) {
  const recorded = recordedReceiptAmount(receipt);
  const receiptAmount = recorded + (receipt.pantMinor ?? 0) - receipt.returnedPantMinor;
  const difference = receipt.receiptTotalMinor === null ? null : receipt.receiptTotalMinor - receiptAmount;
  return (
    <div className="grid gap-3">
      <SectionHeading aside={`${receipt.lines.length} ${receipt.lines.length === 1 ? "rad" : "rader"}`}>Kvittorader</SectionHeading>
      <Rows voided={voided}>
        {receipt.lines.map((line, index) => {
          const units = stockPurchaseUnits(line);
          const product = catalogue.products.find(({ id }) => id === line.productId);
          const productName = product?.name ?? line.productId;
          return (
            <Row key={index}>
              <strong className="min-w-0 wrap-anywhere">{productName}</strong>
              <strong className="tabular-nums">{formatPrice(line.netAmountMinor)}</strong>
              <p className="col-span-2 text-muted-foreground tabular-nums">
                {line.unitsPerPack === null ? `${units} st` : `${line.quantity} × ${line.unitsPerPack} (${units} enheter)`}
                {" · "}{formatPrice(line.netAmountMinor / units)} per styck
                {line.pantMinor !== null && ` · Pant ${formatPrice(line.pantMinor)}`}
              </p>
              {line.note && <p className="col-span-2 whitespace-pre-wrap wrap-anywhere">{line.note}</p>}
              {product?.productUrl && <div className="col-span-2"><ProductLink href={product.productUrl} productName={productName} /></div>}
            </Row>
          );
        })}
      </Rows>
      <dl className="grid grid-cols-[1fr_auto] gap-x-5 gap-y-1.5 rounded-xl border bg-muted/40 px-3 py-3 tabular-nums">
        <dt className="text-muted-foreground">Summa kvittorader</dt><dd className="text-right">{formatPrice(recorded)}</dd>
        {receipt.pantMinor !== null && <>
          <dt className="text-muted-foreground">Separat pant</dt><dd className="text-right">{formatPrice(receipt.pantMinor)}</dd>
        </>}
        {receipt.returnedPantMinor > 0 && <>
          <dt className="text-muted-foreground">Returpant</dt><dd className="text-right">−{formatPrice(receipt.returnedPantMinor)}</dd>
        </>}
        {receipt.receiptTotalMinor !== null && <>
          <dt className="border-t pt-1.5 font-semibold">Angiven kvittosumma</dt>
          <dd className="border-t pt-1.5 text-right font-semibold">{formatPrice(receipt.receiptTotalMinor)}</dd>
          <dt className="text-muted-foreground">Skillnad mot kvittot</dt>
          <dd className={`text-right ${difference ? "font-semibold text-destructive" : ""}`}>{formatPrice(difference ?? 0)}</dd>
        </>}
      </dl>
      {receipt.note && <p className="whitespace-pre-wrap wrap-anywhere">{receipt.note}</p>}
    </div>
  );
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
  const names = new Map(catalogue.products.map(({ id, name }) => [id, name]));
  const movements: MovementView[] = stockPurchase.movements.map((movement) => ({
    ...movement, productName: names.get(movement.productId) ?? movement.productId,
  }));
  return (
    <div className="grid gap-4 text-sm">
      {voided && <VoidedNotice at={stockPurchase.voidedAt} by={stockPurchase.voidedBy} reason={stockPurchase.voidReason} />}
      <Facts items={[
        { label: "Ankom", value: <Time value={stockPurchase.effectiveAt} /> },
        { label: "Sparad", value: <><Time value={stockPurchase.recordedAt} />{stockPurchase.savedBy && <span className="block text-xs font-normal text-muted-foreground">av {stockPurchase.savedBy}</span>}</> },
        stockPurchase.supplier && { label: "Leverantör", value: stockPurchase.supplier.name, wide: true },
        stockPurchase.backdatingReason && { label: "Anledning till sen registrering", value: stockPurchase.backdatingReason, wide: true },
      ]} />
      <Receipt receipt={stockPurchase} catalogue={catalogue} voided={voided} />
      {movements.length > 0 && <MovementsDisclosure count={movements.length}>
        <MovementList movements={movements} voided={voided} />
      </MovementsDisclosure>}
      {onRedo && <div className="dialog-actions">
        {voided
          ? <Button type="button" variant="outline" className="h-11" onClick={redo}>Gör om</Button>
          : <>
            <Button type="button" variant="ghost" className="h-11" onClick={() => setVoiding("void")}>Makulera</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => setVoiding("redo")}>Makulera och gör om</Button>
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
