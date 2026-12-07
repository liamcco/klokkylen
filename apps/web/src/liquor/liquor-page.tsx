import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { LiquorProduct } from "../../../../shared/liquor";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { liquorRequest, useLiquorSave } from "./api";
import { BottleHistory } from "./bottle-history";
import { EmptyForm, OpeningStockForm, readEmptyingTime } from "./forms";

function LiquorRow({ product }: { product: LiquorProduct }) {
  const { id, name, opened, unopened, hasOpeningStock } = product;
  const [panel, setPanel] = useState<"opening-stock" | "empty" | null>(null);
  const [showBottles, setShowBottles] = useState(false);
  const [emptyingStart, setEmptyingStart] = useState(() => new Date());
  const close = () => setPanel(null);
  const save = useLiquorSave(`/${id}/actions`, close);
  return <li className="grid gap-3 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
      <div>
        <h2 className="text-lg font-semibold">{name}</h2>
        <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
          <strong className="font-medium text-foreground">{opened}</strong> opened
          <span aria-hidden="true"> · </span><span className="sr-only">, </span>
          <strong className="font-medium text-foreground">{unopened}</strong> unopened
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!unopened || !!panel || save.isPending}
          onClick={() => save.mutate(() => ({ action: "open" }))}>Open</Button>
        <Button size="sm" variant="outline" disabled={opened + unopened === 0 || !!panel || save.isPending}
          onClick={() => { save.reset(); setEmptyingStart(new Date()); setPanel("empty"); }}>Empty</Button>
      </div>
    </div>
    {panel === "empty" && <EmptyForm initial={emptyingStart} save={save} onClose={close} onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      save.mutate(() => ({ action: "empty", emptiedAt: readEmptyingTime(data, emptyingStart) }));
    }} />}
    {panel === "opening-stock" && <OpeningStockForm id={id} onClose={close} />}
    {panel === null && save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {!hasOpeningStock && panel !== "opening-stock" && <Button size="sm" variant="link" className="px-0" disabled={!!panel || save.isPending}
        onClick={() => { save.reset(); setPanel("opening-stock"); }}>Record opening stock</Button>}
      <Button size="sm" variant="link" className="px-0" aria-expanded={showBottles} onClick={() => setShowBottles(!showBottles)}>
        Bottles and corrections
      </Button>
    </div>
    {showBottles && <BottleHistory productId={id} />}
  </li>;
}

export function LiquorPage() {
  const liquor = useQuery({
    queryKey: ["liquor"],
    queryFn: ({ signal }) => liquorRequest<LiquorProduct[]>("", { signal }),
  });
  const nav = buttonVariants({ variant: "link", className: "px-0" });
  return <main className="page-shell max-w-[56rem]">
    <header className="mb-6">
      <nav aria-label="Navigation" className="mb-2 flex flex-wrap gap-x-4">
        <Link to="/" className={nav}>Klokkylen</Link>
        <Link to="/admin/products" className={nav}>Product catalogue</Link>
        <Link to="/admin/shipments" className={nav}>Shipments</Link>
      </nav>
      <h1>Liquor</h1>
    </header>
    {liquor.isPending && <p role="status" className="text-sm text-muted-foreground">Loading liquor…</p>}
    {liquor.isError && <Alert variant="destructive">
      <AlertTitle>{liquor.error.message}</AlertTitle>
      <Button variant="link" onClick={() => void liquor.refetch()}>Retry</Button>
    </Alert>}
    {liquor.data?.length === 0 && <p className="text-sm text-muted-foreground">Register a liquor product in the product catalogue to start tracking bottles.</p>}
    {!!liquor.data?.length && <ul className="divide-y rounded-xl border bg-card">
      {liquor.data.map((product) => <LiquorRow key={product.id} product={product} />)}
    </ul>}
  </main>;
}
