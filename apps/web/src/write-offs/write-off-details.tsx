import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ProductList } from "@klokkylen/contracts/catalogue";
import { maxReasonLength } from "@klokkylen/contracts/ledger";
import { wasteReasonLabels, type WriteOff, type WriteOffKind } from "@klokkylen/contracts/write-offs";
import { formatPrice } from "~/catalogue/format";
import { bottleLabel, formatCentilitres } from "~/liquor/format";
import { ApiError } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { Form } from "~/shared/ui/form";
import { Textarea } from "~/shared/ui/textarea";
import { Chip, Facts, Row, Rows, SectionHeading, Time, VoidedNotice } from "~/records/detail-ui";
import { writeOffQuery } from "./api";
import { voidWriteOffOptions } from "./mutations";
import { prefillFrom, type WriteOffPrefill } from "./write-off-form";

function VoidWriteOff({ writeOff, redo, onClose, onVoided }: {
  writeOff: WriteOff;
  redo: boolean;
  onClose: () => void;
  onVoided: () => void;
}) {
  const queryClient = useQueryClient();
  const voidIt = useMutation(voidWriteOffOptions(queryClient));
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  return <AppDialog open centered onClose={onClose} title={redo ? "Makulera och gör om?" : "Makulera?"}
    description={redo
      ? "Händelsen makuleras och ett nytt formulär öppnas med samma uppgifter. Lagret räknas om från händelsens tid."
      : "Händelsen ligger kvar, överstruken, men påverkar inte längre lagret. Lagret räknas om från händelsens tid."}>
    <Form submit={() => {
      if (!reason.trim()) return setMissing(true);
      voidIt.mutate({ id: writeOff.id, reason }, { onSuccess: onVoided });
    }}>
      <fieldset disabled={voidIt.isPending} className="grid gap-3">
        <label className="grid gap-1.5 text-sm font-medium" htmlFor="void-reason">
          Anledning
          <Textarea id="void-reason" value={reason} maxLength={maxReasonLength} aria-required aria-invalid={missing || undefined}
            aria-describedby={missing ? "void-reason-error" : undefined}
            onChange={(event) => { setReason(event.target.value); setMissing(false); }} />
        </label>
        {missing && <p id="void-reason-error" className="text-sm text-destructive">Ange varför händelsen makuleras.</p>}
        {voidIt.error && <Alert variant="destructive"><AlertTitle>{voidIt.error.message}</AlertTitle></Alert>}
        <div className="dialog-actions">
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>Avbryt</Button>
          <Button type="submit" variant="destructive" className="h-11">
            {voidIt.isPending ? "Makulerar…" : redo ? "Makulera och gör om" : "Makulera"}
          </Button>
        </div>
      </fieldset>
    </Form>
  </AppDialog>;
}

/** A Svinn or Representation with its lines and valued movements. It can be voided, optionally entered again prefilled. */
export function WriteOffDetails({ kind, id, catalogue, onRedo }: {
  kind: WriteOffKind;
  id: string;
  catalogue: ProductList;
  onRedo: (prefill: WriteOffPrefill) => void;
}) {
  const detail = useQuery(writeOffQuery(kind, id));
  const [voiding, setVoiding] = useState<"void" | "redo" | null>(null);
  if (detail.isPending) return <p role="status" className="text-muted-foreground">Läser in…</p>;
  if (detail.error instanceof ApiError && detail.error.status === 404) return <p role="status">Händelsen finns inte.</p>;
  if (detail.isError) return <Alert variant="destructive">
    <AlertTitle>{detail.error.message}</AlertTitle>
    <Button variant="link" onClick={() => void detail.refetch()}>Försök igen</Button>
  </Alert>;

  const writeOff = detail.data;
  const voided = writeOff.status === "void";
  const names = new Map(catalogue.products.map(({ id, name }) => [id, name]));
  const movements = new Map(writeOff.movements.map((movement, index) => [writeOff.lines[index]?.id, movement]));
  return (
    <div className="grid gap-4 text-sm">
      {voided && <VoidedNotice at={writeOff.voidedAt} by={writeOff.voidedBy} reason={writeOff.voidReason} />}
      <Facts items={[
        { label: "Tidpunkt", value: <Time value={writeOff.effectiveAt} /> },
        { label: "Sparad", value: <><Time value={writeOff.recordedAt} />{writeOff.savedBy && <span className="block text-xs font-normal text-muted-foreground">av {writeOff.savedBy}</span>}</> },
        writeOff.reason && { label: "Orsak", value: wasteReasonLabels[writeOff.reason], wide: true },
        writeOff.backdatingReason && { label: "Anledning till sen registrering", value: writeOff.backdatingReason, wide: true },
        writeOff.note && { label: "Anteckning", value: writeOff.note, wide: true },
      ]} />
      <div className="grid gap-2">
        <SectionHeading aside={`${writeOff.lines.length} ${writeOff.lines.length === 1 ? "rad" : "rader"}`}>Drycker</SectionHeading>
        <Rows voided={voided}>
          {writeOff.lines.map((line) => {
            const movement = movements.get(line.id);
            return <Row key={line.id}>
              <div className="min-w-0">
                <strong className="wrap-anywhere">{names.get(line.productId) ?? line.productId}</strong>
                {line.bottleId && <p className="text-xs text-muted-foreground">{bottleLabel(line.bottleId)}</p>}
              </div>
              <strong className="tabular-nums">{line.bottleId ? formatCentilitres(line.quantity) : `${line.quantity} st`}</strong>
              {movement && <p className="col-span-2 flex flex-wrap items-center gap-x-2 text-muted-foreground tabular-nums">
                <span>Saldo {line.bottleId ? formatCentilitres(movement.balanceBefore) : movement.balanceBefore} → <span className="font-medium text-foreground">{line.bottleId ? formatCentilitres(movement.balanceAfter) : movement.balanceAfter}</span></span>
                {movement.balanceAfter < 0 && <Chip tone="warning">Negativt saldo</Chip>}
              </p>}
              {movement && <p className="col-span-2 text-xs text-muted-foreground tabular-nums">
                Värde {formatPrice(movement.unitCostMinor * line.quantity)}
                {" · "}{line.bottleId ? `${formatPrice(movement.unitCostMinor * 10)} per cl` : `${formatPrice(movement.unitCostMinor)} per styck`}
              </p>}
              {line.note && <p className="col-span-2 whitespace-pre-wrap wrap-anywhere">{line.note}</p>}
            </Row>;
          })}
        </Rows>
      </div>
      <div className="dialog-actions">
        {voided
          ? <Button type="button" variant="outline" className="h-11" onClick={() => onRedo(prefillFrom(writeOff))}>Gör om</Button>
          : <>
            <Button type="button" variant="ghost" className="h-11" onClick={() => setVoiding("void")}>Makulera</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => setVoiding("redo")}>Makulera och gör om</Button>
          </>}
      </div>
      {voiding && <VoidWriteOff writeOff={writeOff} redo={voiding === "redo"} onClose={() => setVoiding(null)}
        onVoided={() => {
          const thenRedo = voiding === "redo";
          setVoiding(null);
          if (thenRedo) onRedo(prefillFrom(writeOff));
        }} />}
    </div>
  );
}
