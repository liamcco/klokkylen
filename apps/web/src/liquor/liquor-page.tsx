import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight, History } from "lucide-react";
import { useState } from "react";
import type { Product } from "@klokkylen/contracts/catalogue";
import type { LiquorBottle, LiquorProduct } from "@klokkylen/contracts/liquor";
import { pageQueryRefresh } from "~/shared/page-query";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { productsQuery } from "~/catalogue/api";
import { ProductArt } from "~/fridge/drink-art";
import { liquorBottlesQuery, liquorProductsQuery } from "./api";
import { EmptyForm, VoidForm } from "./forms";
import { bottleLabel, fillPercent, formatBottleCount, formatCentilitres } from "./format";
import { bottleActionOptions, voidBottleActionOptions } from "./mutations";

function BottleCounts({ opened, unopened, remainingMl }: Pick<LiquorProduct, "opened" | "unopened" | "remainingMl">) {
  return <span className="block text-sm text-muted-foreground tabular-nums">
    {formatBottleCount(opened, "opened")}
    <span aria-hidden="true"> · </span><span className="sr-only">, </span>
    {formatBottleCount(unopened, "unopened")}
    <span aria-hidden="true"> · </span><span className="sr-only">, </span>
    {formatCentilitres(remainingMl)} kvar
  </span>;
}

type Levels = Pick<Product, "minLevel" | "parLevel">;

function LevelsLine({ minLevel, parLevel }: Levels) {
  if (minLevel === null && parLevel === null) return null;
  return <span className="block text-sm text-muted-foreground tabular-nums">
    {minLevel !== null && `Min ${formatCentilitres(minLevel)}`}
    {minLevel !== null && parLevel !== null && " · "}
    {parLevel !== null && `Påfyllning ${formatCentilitres(parLevel)}`}
  </span>;
}

function LiquorRow({ product, levels, onSelect }: { product: LiquorProduct; levels?: Levels; onSelect?: () => void }) {
  const className = "flex w-full cursor-pointer items-center gap-3 p-4 text-left hover:bg-muted/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:p-5";
  const contents = <>
    <span className="flex h-14 w-10 shrink-0 items-end justify-center rounded-md bg-muted/70 p-1.5 text-[#865432]">
      <ProductArt container="bottle" imageUrl={product.imageUrl} className="size-full" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-lg font-semibold wrap-anywhere">{product.name}</span>
      {onSelect
        ? <BottleCounts opened={product.opened} unopened={product.unopened} remainingMl={product.remainingMl} />
        : <span className="block text-sm text-muted-foreground">Visa historik</span>}
      {onSelect && levels && <LevelsLine {...levels} />}
    </span>
    <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
  </>;

  return <li>
    {onSelect
      ? <button type="button" aria-haspopup="dialog" onClick={onSelect} className={className}>{contents}</button>
      : <Link to="/admin/records" search={{ products: [product.id] }} className={className}>{contents}</Link>}
  </li>;
}

function LiquorHistoryLink({ productId }: { productId: string }) {
  return <Link to="/admin/records" search={{ products: [productId] }}
    className={buttonVariants({ variant: "outline", className: "h-11" })}>
    <History aria-hidden="true" /> Historik
  </Link>;
}

const statusLabels: Record<LiquorBottle["status"], string> = { unopened: "Oöppnad", opened: "Öppnad", empty: "Tom" };

function BottleLevel({ bottle }: { bottle: LiquorBottle }) {
  const percent = fillPercent(bottle.remainingMl, bottle.volumeMl);
  return <div className="grid gap-1">
    <div role="meter" aria-label="Kvar i flaskan" aria-valuemin={0} aria-valuemax={bottle.volumeMl} aria-valuenow={Math.max(bottle.remainingMl, 0)}
      aria-valuetext={`${formatCentilitres(Math.max(bottle.remainingMl, 0))} av ${formatCentilitres(bottle.volumeMl)}`}
      className="h-2 overflow-hidden rounded-full bg-muted">
      <div className="h-full bg-[#865432]" style={{ width: `${percent}%` }} />
    </div>
    <span className="text-sm text-muted-foreground tabular-nums">
      {statusLabels[bottle.status]} · {formatCentilitres(Math.max(bottle.remainingMl, 0))} av {formatCentilitres(bottle.volumeMl)}
    </span>
  </div>;
}

type BottleTask =
  | { kind: "empty"; bottle: LiquorBottle; initial: Date }
  | { kind: "void"; recordId: string; label: string };

function LiquorDetail({ product, onClose }: { product: LiquorProduct; onClose: () => void }) {
  const { id, name, imageUrl, opened, unopened } = product;
  const queryClient = useQueryClient();
  const bottles = useQuery(liquorBottlesQuery(id));
  const [task, setTask] = useState<BottleTask | null>(null);
  const closeTask = () => setTask(null);
  const action = useMutation(bottleActionOptions(queryClient));
  const voidAction = useMutation(voidBottleActionOptions(queryClient));
  const inStock = opened + unopened > 0;
  const shown = bottles.data?.bottles.filter(({ status, emptyingId }) => status !== "empty" || emptyingId) ?? [];
  const busy = action.isPending || voidAction.isPending;

  return <AppDialog open centered onClose={onClose} title={name}>
    <div className="grid gap-4 pb-5">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-28 w-20 shrink-0 items-center justify-center rounded-lg bg-muted p-2 text-[#865432]">
          <ProductArt container="bottle" imageUrl={imageUrl} className="h-full max-w-full" />
        </div>
        <div role="status">
          {inStock ? <BottleCounts opened={opened} unopened={unopened} remainingMl={product.remainingMl} />
            : <span className="text-sm font-medium">Inga flaskor i lager.</span>}
        </div>
      </div>
      {bottles.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in flaskorna…</p>}
      {bottles.isError && <Alert variant="destructive"><AlertTitle>{bottles.error.message}</AlertTitle></Alert>}
      {task?.kind === "empty" && <div className="border-t pt-3">
        <EmptyForm initial={task.initial} save={action} onClose={closeTask} onSubmit={(effectiveAt) =>
          action.mutate({ bottleId: task.bottle.id, kind: "bottle-emptying", body: { effectiveAt } }, { onSuccess: closeTask })} />
      </div>}
      {task?.kind === "void" && <div className="border-t pt-3">
        <VoidForm label={task.label} save={voidAction} onClose={closeTask} onSubmit={(reason) =>
          voidAction.mutate({ id: task.recordId, reason }, { onSuccess: closeTask })} />
      </div>}
      {!task && shown.length > 0 && <ul className="grid gap-3 border-t pt-3">
        {shown.map((bottle) => <li key={bottle.id} className="grid gap-2">
          <span className="font-medium">{bottleLabel(bottle.id)}</span>
          <BottleLevel bottle={bottle} />
          <div className="flex flex-wrap gap-2">
            {bottle.status === "unopened" && <Button className="h-11" variant="outline" disabled={busy}
              onClick={() => action.mutate({ bottleId: bottle.id, kind: "bottle-opening" })}>Öppna</Button>}
            {bottle.status !== "empty" && <Button className="h-11" variant="outline" disabled={busy}
              onClick={() => { action.reset(); setTask({ kind: "empty", bottle, initial: new Date() }); }}>Töm</Button>}
            {bottle.emptyingId && <Button className="h-11" variant="ghost" disabled={busy}
              onClick={() => { voidAction.reset(); setTask({ kind: "void", recordId: bottle.emptyingId!, label: "Makulera tömningen" }); }}>
              Makulera tömningen</Button>}
            {bottle.status === "opened" && bottle.openingId && <Button className="h-11" variant="ghost" disabled={busy}
              onClick={() => { voidAction.reset(); setTask({ kind: "void", recordId: bottle.openingId!, label: "Makulera öppningen" }); }}>
              Makulera öppningen</Button>}
          </div>
        </li>)}
      </ul>}
      {!task && <div className="flex flex-wrap gap-2 border-t pt-3"><LiquorHistoryLink productId={id} /></div>}
      {!task && action.error && <Alert variant="destructive"><AlertTitle>{action.error.message}</AlertTitle></Alert>}
    </div>
  </AppDialog>;
}

export function LiquorPage() {
  const liquor = useQuery({ ...liquorProductsQuery, refetchInterval: pageQueryRefresh.refetchInterval });
  const products = useQuery(productsQuery);
  const levelsOf = (id: string) => products.data?.products.find((product) => product.id === id);
  const present = liquor.data?.filter(({ opened, unopened }) => opened + unopened > 0) ?? [];
  const previouslyStocked = liquor.data?.filter(({ opened, unopened, hasPastStock }) => hasPastStock && opened + unopened === 0) ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detail = liquor.data?.find(({ id }) => id === selectedId);

  return <>
    {liquor.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in sprit…</p>}
    {liquor.isError && <Alert variant="destructive">
      <AlertTitle>{liquor.error.message}</AlertTitle>
      <Button variant="link" onClick={() => void liquor.refetch()}>Försök igen</Button>
    </Alert>}
    {liquor.data && !present.length && <p className="text-sm text-muted-foreground">Inga spritflaskor i lager.</p>}
    {present.length > 0 && <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {present.map((product) => <LiquorRow key={product.id} product={product} levels={levelsOf(product.id)} onSelect={() => setSelectedId(product.id)} />)}
    </ul>}
    {previouslyStocked.length > 0 && <section aria-labelledby="previous-liquor-heading" className="mt-6">
      <h3 id="previous-liquor-heading" className="mb-2 text-base font-semibold">Tidigare i lager</h3>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {previouslyStocked.map((product) => <LiquorRow key={product.id} product={product} />)}
      </ul>
    </section>}
    {detail && <LiquorDetail key={detail.id} product={detail} onClose={() => setSelectedId(null)} />}
  </>;
}
