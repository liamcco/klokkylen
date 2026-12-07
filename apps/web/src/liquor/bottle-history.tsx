import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { BottleCorrection, LiquorBottle } from "../../../../shared/liquor";
import { formatPrice } from "../catalogue/format";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { liquorRequest, useLiquorSave } from "./api";
import { BottleCostField, CorrectionReason, EmptyingTimeField, FormActions, readCost, readEmptyingTime } from "./forms";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

function BottleTime({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

function costLabel(cost: number | null) {
  return cost === null ? "Unknown" : formatPrice(cost);
}

const correctionLabels: Record<BottleCorrection, string> = {
  "reverse-opening": "Reverse opening",
  "correct-emptying": "Correct emptying time",
  restore: "Restore bottle",
  "set-cost": "Update purchase cost",
};

const historyLabels: Record<LiquorBottle["history"][number]["action"], string> = {
  open: "Opened",
  empty: "Emptied",
  "reverse-opening": "Opening reversed",
  "correct-emptying": "Emptying time corrected",
  restore: "Restored",
  "set-cost": "Purchase cost updated",
  remove: "Removed by shipment correction",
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
      <FormActions label="Save correction" save={save} onClose={onClose} />
    </fieldset>
  </form>;
}

function BottleRow({ bottle }: { bottle: LiquorBottle }) {
  const [correction, setCorrection] = useState<BottleCorrection | null>(null);
  const { openedAt, emptiedAt, removedAt, arrivedAt, shipmentId, costMinor } = bottle;
  const availableCorrections: BottleCorrection[] = [];
  if (!removedAt) {
    if (emptiedAt) availableCorrections.push("correct-emptying", "restore");
    if (openedAt) availableCorrections.push("reverse-opening");
    if (!shipmentId) availableCorrections.push("set-cost");
  }

  return <li className="grid gap-3 py-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="grid gap-1">
        <strong>{removedAt ? "Removed" : emptiedAt ? "Emptied" : openedAt ? "Opened" : "Unopened"}</strong>
        <p className="text-muted-foreground">{shipmentId ? "Shipment arrival" : "Opening stock"} <BottleTime value={arrivedAt} /></p>
        {openedAt && <p className="text-muted-foreground">Opened <BottleTime value={openedAt} /></p>}
        {emptiedAt && <p className="text-muted-foreground">Emptied <BottleTime value={emptiedAt} /></p>}
      </div>
      <p className="text-muted-foreground">Purchase cost · <span className="font-medium text-foreground">{costLabel(costMinor)}</span></p>
    </div>
    {correction ? <BottleCorrectionForm key={`${correction}-${bottle.revision}`} action={correction} bottle={bottle} onClose={() => setCorrection(null)} />
      : availableCorrections.length > 0 && <div className="flex flex-wrap gap-2">
        {availableCorrections.map((action) => <Button key={action} variant="outline" size="sm" onClick={() => setCorrection(action)}>
          {correctionLabels[action]}
        </Button>)}
      </div>}
    {bottle.history.length > 0 && <details>
      <summary className="w-fit cursor-pointer">Bottle history</summary>
      <ul className="mt-2 grid gap-2 border-l pl-3">
        {bottle.history.map(({ revision, action, previous, reason, recordedAt, recordedBy }) => <li key={revision} className="grid gap-1">
          <p><strong>{historyLabels[action]}</strong> · <BottleTime value={recordedAt} />{recordedBy && ` by ${recordedBy}`}</p>
          {reason && <p className="break-words">{reason}</p>}
          {action === "reverse-opening" && previous.openedAt && <p className="text-muted-foreground">Previously opened <BottleTime value={previous.openedAt} /></p>}
          {(action === "correct-emptying" || action === "restore") && previous.emptiedAt && <p className="text-muted-foreground">
            Previously emptied <BottleTime value={previous.emptiedAt} />
          </p>}
          {action === "set-cost" && <p className="text-muted-foreground">Previous purchase cost · {costLabel(previous.costMinor)}</p>}
        </li>)}
      </ul>
    </details>}
  </li>;
}

export function BottleHistory({ productId, bottleId }: { productId: string; bottleId?: string }) {
  const history = useQuery({
    queryKey: ["liquor", productId],
    queryFn: ({ signal }) => liquorRequest<{ bottles: LiquorBottle[] }>(`/${productId}`, { signal }),
  });
  if (history.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading bottles…</p>;
  if (history.isError) return <Alert variant="destructive">
    <AlertTitle>{history.error.message}</AlertTitle>
    <Button variant="link" onClick={() => void history.refetch()}>Retry</Button>
  </Alert>;
  const bottles = bottleId ? history.data.bottles.filter((bottle) => bottle.id === bottleId) : history.data.bottles;
  if (bottleId && !bottles.length) return <p role="status">Bottle could not be found.</p>;
  if (!bottles.length) return <p className="text-sm text-muted-foreground">No bottles recorded.</p>;
  return <ul aria-label="Bottles" className="divide-y border-t text-sm">
    {bottles.map((bottle) => <BottleRow key={bottle.id} bottle={bottle} />)}
  </ul>;
}
