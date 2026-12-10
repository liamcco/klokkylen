import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { maxReasonLength } from "@klokkylen/contracts/ledger";
import type { StockCount } from "@klokkylen/contracts/stock-counts";
import { formatPrice } from "~/catalogue/format";
import { bottleLabel, formatCentilitres } from "~/liquor/format";
import { ApiError } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { Chip, Chips, Delta, Facts, Row, Rows, SectionHeading, Time, VoidedNotice, signed } from "~/records/detail-ui";
import { Form } from "~/shared/ui/form";
import { Textarea } from "~/shared/ui/textarea";
import { localDeviceStorage } from "~/stock-purchases/purchase-draft";
import { BottleFill } from "./bottle-count";
import { stockCountQuery } from "./api";
import { keepStockCountDraft, stockCountDraftFrom } from "./count-draft";
import { isLargeDifference } from "./count-review";
import { voidStockCountOptions } from "./mutations";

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
    <div className="grid gap-4 text-sm">
      {voided && <VoidedNotice at={stockCount.voidedAt} by={stockCount.voidedBy} reason={stockCount.voidReason} />}
      <Chips>
        <Chip>{stockCount.partial ? "Delinventering" : "Hel inventering"}</Chip>
        {report && <Chip>Från rapport</Chip>}
      </Chips>
      <Facts items={[
        { label: "Räknades", value: <Time value={stockCount.effectiveAt} /> },
        { label: "Sparad", value: <><Time value={stockCount.recordedAt} />{stockCount.savedBy && <span className="block text-xs font-normal text-muted-foreground">av {stockCount.savedBy}</span>}</> },
        stockCount.backdatingReason && { label: "Anledning till sen registrering", value: stockCount.backdatingReason, wide: true },
        report && {
          label: "Rapport", wide: true,
          value: <>{report.decision === "confirmed" ? "Slut bekräftat" : "Dryck fanns kvar"}
            <span className="block text-xs font-normal text-muted-foreground">Rapporterad <Time value={report.reportedAt} />{report.reportedBy && ` av ${report.reportedBy}`}</span></>,
        },
        stockCount.note && { label: "Anteckning", value: stockCount.note, wide: true },
      ]} />
      <div className="grid gap-2">
        <SectionHeading>Räknade drycker</SectionHeading>
        <Rows voided={voided}>
          {stockCount.bottles.map((bottle) => <Row key={bottle.bottleId}>
            <div className="min-w-0">
              <strong className="wrap-anywhere">{bottle.productName}</strong>
              <p className="text-xs text-muted-foreground">{bottleLabel(bottle.bottleId)}{bottle.found && " · Hittad flaska"}</p>
            </div>
            <strong className="tabular-nums"><BottleFill remainingMl={bottle.remainingMl} volumeMl={bottle.volumeMl} /></strong>
            {bottle.expectedMl !== null && <p className="col-span-2 flex flex-wrap items-center gap-x-2 text-muted-foreground tabular-nums">
              Förväntat <BottleFill remainingMl={bottle.expectedMl} volumeMl={bottle.volumeMl} />
              <Delta direction={bottle.differenceMl ?? 0}>{(bottle.differenceMl ?? 0) > 0 && "+"}{formatCentilitres(bottle.differenceMl ?? 0)}</Delta>
            </p>}
          </Row>)}
          {stockCount.items.map((item) => {
            const large = item.expectedQuantity !== null && item.difference !== null &&
              isLargeDifference(item.expectedQuantity, item.difference);
            return <Row key={item.productId}>
              <strong className="min-w-0 wrap-anywhere">{item.productName}</strong>
              <strong className="text-base tabular-nums">{item.quantity}</strong>
              {(item.openingStock || item.expectedQuantity !== null) && <p className="col-span-2 flex flex-wrap items-center gap-x-2 text-muted-foreground tabular-nums">
                {item.openingStock ? "Ingående lager" : <>
                  Förväntat {item.expectedQuantity}
                  <Delta direction={item.difference ?? 0} className={large ? "ring-1 ring-destructive/40" : undefined}>{signed(item.difference ?? 0)}</Delta>
                </>}
              </p>}
              {item.openingStock && item.unitCostMinor !== null && <p className="col-span-2 text-xs text-muted-foreground tabular-nums">
                Inköpspris {formatPrice(item.unitCostMinor)} per styck
              </p>}
              {item.unknownCost && <p className="col-span-2 font-medium text-destructive">Inköpspris saknas. Lagret värderas till 0 kr.</p>}
              {item.note && <p className="col-span-2 whitespace-pre-wrap break-words">{item.note}</p>}
            </Row>;
          })}
        </Rows>
      </div>
      {onRedo && <div className="dialog-actions">
        {voided
          ? <Button type="button" variant="outline" className="h-11" onClick={redo}>Gör om</Button>
          : <>
            <Button type="button" variant="ghost" className="h-11" onClick={() => setVoiding("void")}>Makulera</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => setVoiding("redo")}>Makulera och gör om</Button>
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
