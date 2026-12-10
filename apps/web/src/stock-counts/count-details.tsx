import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { maxReasonLength } from "@klokkylen/contracts/ledger";
import type { StockCount } from "@klokkylen/contracts/stock-counts";
import { formatPrice } from "~/catalogue/format";
import { bottleLabel, formatCentilitres } from "~/liquor/format";
import { ApiError } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { Disclosure } from "~/shared/ui/disclosure";
import { Form } from "~/shared/ui/form";
import { Textarea } from "~/shared/ui/textarea";
import { localDeviceStorage } from "~/stock-purchases/purchase-draft";
import { BottleFill } from "./bottle-count";
import { stockCountQuery } from "./api";
import { keepStockCountDraft, stockCountDraftFrom } from "./count-draft";
import { isLargeDifference } from "./count-review";
import { voidStockCountOptions } from "./mutations";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });

function CountTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

function signed(value: number) {
  return value > 0 ? `+${value}` : String(value);
}

function VoidStockCount({ count, redo, onClose, onVoided }: {
  count: StockCount;
  redo: boolean;
  onClose: () => void;
  onVoided: () => void;
}) {
  const queryClient = useQueryClient();
  const voidCount = useMutation(voidStockCountOptions(queryClient));
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  return <AppDialog open centered onClose={onClose} title={redo ? "Makulera och gör om?" : "Makulera inventeringen?"}
    description={redo
      ? "Inventeringen makuleras och ett nytt formulär öppnas med samma antal. Lagret räknas om från inventeringstiden."
      : "Inventeringen ligger kvar, överstruken, men påverkar inte längre lagret. Lagret räknas om från inventeringstiden."}>
    <Form submit={() => {
      if (!reason.trim()) return setMissing(true);
      voidCount.mutate({ id: count.id, reason }, { onSuccess: onVoided });
    }}>
      <fieldset disabled={voidCount.isPending} className="grid gap-3">
        <label className="grid gap-1.5 text-sm font-medium" htmlFor="void-count-reason">
          Anledning
          <Textarea id="void-count-reason" value={reason} maxLength={maxReasonLength} aria-required aria-invalid={missing || undefined}
            aria-describedby={missing ? "void-count-reason-error" : undefined}
            onChange={(event) => { setReason(event.target.value); setMissing(false); }} />
        </label>
        {missing && <p id="void-count-reason-error" className="text-sm text-destructive">Ange varför inventeringen makuleras.</p>}
        {voidCount.error && <Alert variant="destructive"><AlertTitle>{voidCount.error.message}</AlertTitle></Alert>}
        <div className="dialog-actions">
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>Avbryt</Button>
          <Button type="submit" variant="destructive" className="h-11">
            {voidCount.isPending ? "Makulerar…" : redo ? "Makulera och gör om" : "Makulera"}
          </Button>
        </div>
      </fieldset>
    </Form>
  </AppDialog>;
}

/**
 * A stock count with each drink's counted and expected quantity and count difference. A saved count, an Empty report
 * resolution included, can be voided, optionally opening the count form prefilled with it; a voided one stays
 * visible, struck through.
 */
export function CountDetails({ id, inline, onRedo }: {
  id: string;
  inline?: boolean;
  /** Opens the count form, which picks up the prefilled values kept on the device. Without it the details are read-only. */
  onRedo?: () => void;
}) {
  const count = useQuery(stockCountQuery(id));
  const [voiding, setVoiding] = useState<"void" | "redo" | null>(null);
  if (count.isPending) return <p role="status" className="text-sm text-muted-foreground">Läser in inventering…</p>;
  if (count.error instanceof ApiError && count.error.status === 404) return <p role="status">Inventeringen finns inte.</p>;
  if (count.isError) return <Alert variant="destructive">
    <AlertTitle>{count.error.message}</AlertTitle>
    <Button variant="link" className="w-fit px-0" onClick={() => void count.refetch()}>Försök igen</Button>
  </Alert>;

  const stockCount = count.data;
  const voided = stockCount.status === "void";
  const { report } = stockCount;
  function redo() {
    keepStockCountDraft(localDeviceStorage(), stockCountDraftFrom(stockCount));
    onRedo?.();
  }
  return (
    <div className="grid gap-3 text-sm">
      {voided && <Alert>
        <AlertTitle>
          Makulerad{stockCount.voidedAt && <> <CountTime value={stockCount.voidedAt} /></>}
          {stockCount.voidedBy && ` av ${stockCount.voidedBy}`}
        </AlertTitle>
        {stockCount.voidReason && <p className="whitespace-pre-wrap wrap-anywhere">Anledning: {stockCount.voidReason}</p>}
      </Alert>}
      <div className="flex flex-wrap gap-2">
        <Badge variant="secondary">{stockCount.partial ? "Delinventering" : "Hel inventering"}</Badge>
        {report && <Badge variant="secondary">Från rapport</Badge>}
      </div>
      <div>
        <p className="text-muted-foreground">Räknades <CountTime value={stockCount.effectiveAt} /></p>
        <p className="text-muted-foreground">Sparad <CountTime value={stockCount.recordedAt} />{stockCount.savedBy && ` av ${stockCount.savedBy}`}</p>
      </div>
      {stockCount.backdatingReason && <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">
        Anledning till sen registrering: {stockCount.backdatingReason}
      </p>}
      {report && <p className="text-muted-foreground">
        <strong>{report.decision === "confirmed" ? "Slut bekräftat." : "Dryck fanns kvar."}</strong>{" "}
        Rapporterad <CountTime value={report.reportedAt} />{report.reportedBy && ` av ${report.reportedBy}`}.
      </p>}
      <ul className={`divide-y rounded-lg border px-3 ${voided ? "line-through decoration-muted-foreground opacity-70" : ""}`}>
        {stockCount.bottles.map((bottle) => <li key={bottle.bottleId} className="grid gap-1 py-3">
          <h3 className="font-semibold">{bottle.productName} · {bottleLabel(bottle.bottleId)}</h3>
          <p className="tabular-nums">
            Uppskattat <strong><BottleFill remainingMl={bottle.remainingMl} volumeMl={bottle.volumeMl} /></strong>
            {bottle.found && " · Hittad flaska"}
            {bottle.expectedMl !== null && <>
              {" · "}Förväntat <BottleFill remainingMl={bottle.expectedMl} volumeMl={bottle.volumeMl} />
              {" · "}Skillnad {(bottle.differenceMl ?? 0) > 0 && "+"}{formatCentilitres(bottle.differenceMl ?? 0)}
            </>}
          </p>
        </li>)}
        {stockCount.items.map((item) => {
          const large = item.expectedQuantity !== null && item.difference !== null &&
            isLargeDifference(item.expectedQuantity, item.difference);
          return <li key={item.productId} className="grid gap-1 py-3">
            <h3 className="break-words font-semibold">{item.productName}</h3>
            <p className="tabular-nums">
              Räknat <strong>{item.quantity}</strong>
              {item.openingStock && " · Ingående lager"}
              {!item.openingStock && item.expectedQuantity !== null && <>
                {" · "}Förväntat {item.expectedQuantity}
                {" · "}<span className={large ? "font-semibold text-destructive" : undefined}>Skillnad {signed(item.difference ?? 0)}</span>
              </>}
            </p>
            {item.openingStock && item.unitCostMinor !== null && <p className="text-muted-foreground tabular-nums">
              Inköpspris {formatPrice(item.unitCostMinor)} per styck
            </p>}
            {item.unknownCost && <p className="font-medium text-destructive">Inköpspris saknas. Lagret värderas till 0 kr.</p>}
            {item.note && <p className="whitespace-pre-wrap break-words">{item.note}</p>}
          </li>;
        })}
      </ul>
      {stockCount.note && <p className="whitespace-pre-wrap wrap-anywhere">{stockCount.note}</p>}
      {stockCount.movements.length > 0 && <Disclosure inline={inline} label="Lagersaldo" summaryClassName="w-fit cursor-pointer font-medium">
        <ul className="mt-2 grid gap-2">
          {stockCount.movements.map(({ productId, bottleId, quantity, balanceBefore, balanceAfter, averageCostAfterMinor }) => {
            const bottle = stockCount.bottles.find((item) => item.bottleId === bottleId);
            const name = bottle?.productName ?? stockCount.items.find((item) => item.productId === productId)?.productName ?? productId;
            return <li key={bottleId ?? productId}>
              <strong className="wrap-anywhere">{name}{bottleId && ` · ${bottleLabel(bottleId)}`}</strong>
              <p className="tabular-nums">{bottle
                ? <>{formatCentilitres(balanceBefore)} → {formatCentilitres(balanceAfter)} i lager ({quantity > 0 && "+"}{formatCentilitres(quantity)})
                  {" · "}Snittkostnad {formatPrice(averageCostAfterMinor * 10)} per cl</>
                : <>{balanceBefore} → {balanceAfter} i lager ({signed(quantity)}) · Snittkostnad {formatPrice(averageCostAfterMinor)}</>}
              </p>
            </li>;
          })}
        </ul>
      </Disclosure>}
      {onRedo && <div className="flex flex-wrap gap-2">
        {voided
          ? <Button type="button" variant="outline" className="h-11" onClick={redo}>Gör om</Button>
          : <>
            <Button type="button" variant="outline" className="h-11" onClick={() => setVoiding("redo")}>Makulera och gör om</Button>
            <Button type="button" variant="ghost" className="h-11" onClick={() => setVoiding("void")}>Makulera</Button>
          </>}
      </div>}
      {voiding && <VoidStockCount count={stockCount} redo={voiding === "redo"} onClose={() => setVoiding(null)}
        onVoided={() => {
          const thenRedo = voiding === "redo";
          setVoiding(null);
          if (thenRedo) redo();
        }} />}
    </div>
  );
}
