import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { BottleCorrection, LiquorBottle } from "@klokkylen/contracts/liquor";
import { formatPrice } from "~/catalogue/format";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { liquorRequest, useLiquorSave } from "./api";
import { BottleCostField, CorrectionReason, EmptyingTimeField, FormActions, readCost, readEmptyingTime } from "./forms";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "medium" });

function BottleTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

function costLabel(cost: number | null) {
  return cost === null ? "Okänt" : formatPrice(cost);
}

const correctionLabels: Record<BottleCorrection, string> = {
  "reverse-opening": "Ångra öppning",
  "correct-emptying": "Korrigera tömningstid",
  restore: "Ångra tömning",
  "set-cost": "Uppdatera inköpspris",
};

const historyLabels: Record<LiquorBottle["history"][number]["action"], string> = {
  open: "Öppnad",
  empty: "Tömd",
  "reverse-opening": "Öppning ångrad",
  "correct-emptying": "Tömningstid korrigerad",
  restore: "Tömning ångrad",
  "set-cost": "Inköpspris uppdaterat",
  remove: "Borttagen genom korrigering av inköp",
};

function BottleCorrectionForm({ action, bottle, onClose }: {
  action: BottleCorrection;
  bottle: LiquorBottle;
  onClose: () => void;
}) {
  const save = useLiquorSave(`/bottles/${bottle.id}/corrections`, onClose);
  const previousEmptying = bottle.emptiedAt ? new Date(bottle.emptiedAt) : null;
  return <form onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    save.mutate(() => ({
      action,
      reason: data.get("reason"),
      revision: bottle.revision,
      emptiedAt: action === "correct-emptying" && previousEmptying ? readEmptyingTime(data, previousEmptying) : undefined,
      costMinor: action === "set-cost" ? readCost(data.get("cost")) : undefined,
    }));
  }}>
    <fieldset disabled={save.isPending} className="grid min-w-0 gap-3">
      <legend className="mb-2 font-medium">{correctionLabels[action]}</legend>
      {action === "correct-emptying" && previousEmptying && <EmptyingTimeField initial={previousEmptying} />}
      {action === "set-cost" && <BottleCostField costMinor={bottle.costMinor} />}
      <CorrectionReason />
      <FormActions label="Spara korrigering" save={save} onClose={onClose} />
    </fieldset>
  </form>;
}

function BottleRow({ bottle, opening }: { bottle: LiquorBottle; opening: boolean }) {
  const [correction, setCorrection] = useState<BottleCorrection | null>(null);
  const { openedAt, emptiedAt, removedAt, arrivedAt, stockPurchaseId, costMinor } = bottle;
  const availableCorrections: BottleCorrection[] = [];
  if (!removedAt) {
    if (emptiedAt) availableCorrections.push("correct-emptying", "restore");
    if (openedAt) availableCorrections.push("reverse-opening");
    if (!stockPurchaseId) availableCorrections.push("set-cost");
  }

  return <li className="grid gap-3 py-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="grid gap-1">
        <strong>{removedAt ? "Borttagen" : emptiedAt ? "Tömd" : openedAt ? "Öppnad" : "Oöppnad"}</strong>
        <p className="text-muted-foreground">{stockPurchaseId ? "Inköp registrerat" : opening ? "Ingångslager" : "Inventerad"} <BottleTime value={arrivedAt} />{bottle.recordedBy && ` av ${bottle.recordedBy}`}</p>
        {openedAt && <p className="text-muted-foreground">Öppnad <BottleTime value={openedAt} /></p>}
        {emptiedAt && <p className="text-muted-foreground">Tömd <BottleTime value={emptiedAt} /></p>}
      </div>
      <p className="text-muted-foreground">Inköpspris · <span className="font-medium text-foreground">{costLabel(costMinor)}</span></p>
    </div>
    {correction ? <BottleCorrectionForm key={`${correction}-${bottle.revision}`} action={correction} bottle={bottle} onClose={() => setCorrection(null)} />
      : availableCorrections.length > 0 && <div className="flex flex-wrap gap-2">
        {availableCorrections.map((action) => <Button key={action} variant="outline" size="sm" onClick={() => setCorrection(action)}>
          {correctionLabels[action]}
        </Button>)}
      </div>}
    {bottle.history.length > 0 && <details>
      <summary className="w-fit cursor-pointer">Flaskhistorik</summary>
      <ul className="mt-2 grid gap-2 border-l pl-3">
        {bottle.history.map(({ revision, action, previous, reason, recordedAt, recordedBy }) => <li key={revision} className="grid gap-1">
          <p><strong>{historyLabels[action]}</strong> · <BottleTime value={recordedAt} />{recordedBy && ` av ${recordedBy}`}</p>
          {reason && <p className="break-words">{reason}</p>}
          {action === "reverse-opening" && previous.openedAt && <p className="text-muted-foreground">Tidigare öppnad <BottleTime value={previous.openedAt} /></p>}
          {(action === "correct-emptying" || action === "restore") && previous.emptiedAt && <p className="text-muted-foreground">
            Tidigare tömd <BottleTime value={previous.emptiedAt} />
          </p>}
          {action === "set-cost" && <p className="text-muted-foreground">Tidigare inköpspris · {costLabel(previous.costMinor)}</p>}
        </li>)}
      </ul>
    </details>}
  </li>;
}

export function BottleHistory({ productId, bottleId }: { productId: string; bottleId?: string }) {
  const history = useQuery({
    queryKey: ["liquor", productId],
    queryFn: ({ signal }) => liquorRequest<{ bottles: LiquorBottle[]; opening: { recordedAt: string; recordedBy: string | null } | null }>(`/${productId}`, { signal }),
  });
  if (history.isPending) return <p role="status" className="text-sm text-muted-foreground">Läser in flaskor…</p>;
  if (history.isError) return <Alert variant="destructive">
    <AlertTitle>{history.error.message}</AlertTitle>
    <Button variant="link" onClick={() => void history.refetch()}>Försök igen</Button>
  </Alert>;
  const bottles = bottleId ? history.data.bottles.filter((bottle) => bottle.id === bottleId) : history.data.bottles;
  if (bottleId && !bottles.length) return <p role="status">Flaskan kunde inte hittas.</p>;
  const opening = history.data.opening;
  return <>
    {!bottleId && opening?.recordedBy && <p className="mb-2 text-sm text-muted-foreground">
      Ingångslager registrerat <BottleTime value={opening.recordedAt} /> av {opening.recordedBy}
    </p>}
    {bottles.length ? <ul aria-label="Flaskor" className="divide-y border-t text-sm">
      {bottles.map((bottle) => <BottleRow key={bottle.id} bottle={bottle} opening={opening?.recordedAt === bottle.arrivedAt} />)}
    </ul> : <p className="text-sm text-muted-foreground">Inga flaskor registrerade.</p>}
  </>;
}
