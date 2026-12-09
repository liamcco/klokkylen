import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import type { LiquorProduct } from "@klokkylen/contracts/liquor";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { cn } from "~/shared/utils";
import { liquorProductsQuery } from "~/liquor/api";
import { formatBottleCount } from "~/liquor/format";
import { ProductArt } from "./drink-art";
import { DrinkTags } from "./drink-tags";
import { FridgeShelf } from "./fridge-shelf";

export function LiquorCompartment({ view, perPage, admin }: {
  view: "fridge" | "list";
  perPage: number;
  admin: boolean;
}) {
  if (view === "list") {
    return admin ? <LiquorStock view={view} perPage={perPage} /> : null;
  }

  return (
    <div className="fridge-shell liquor-compartment">
      {admin ? <LiquorStock view={view} perPage={perPage} /> : (
        <section aria-labelledby="liquor-cover-title" className="liquor-cover">
          <Lock aria-hidden="true" className="size-6 text-primary" />
          <h2 id="liquor-cover-title" className="text-sm font-semibold">
            Spritförråd<span className="sr-only"> (låst)</span>
          </h2>
        </section>
      )}
    </div>
  );
}

function LiquorStock({ view, perPage }: { view: "fridge" | "list"; perPage: number }) {
  const liquor = useQuery(liquorProductsQuery);
  const bottles = liquor.data?.filter(({ opened, unopened }) => opened + unopened > 0);
  const emptyMessage = "Inga spritflaskor i lådan.";

  const status = (
    <>
      {liquor.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in sprit…</p>}
      {liquor.isError && (
        <Alert variant="destructive">
          <AlertTitle>{liquor.error.message}</AlertTitle>
          <Button variant="link" className="w-fit px-0" onClick={() => void liquor.refetch()}>Försök igen</Button>
        </Alert>
      )}
    </>
  );

  if (view === "list") {
    return (
      <section aria-labelledby="liquor-list" className="rounded-xl border bg-card px-4 py-3">
        <h2 id="liquor-list" className="text-sm font-semibold">Spritförråd</h2>
        {status}
        {bottles?.length === 0 && <p className="py-2 text-sm text-muted-foreground">{emptyMessage}</p>}
        {!!bottles?.length && (
          <ul className="divide-y">
            {bottles.map((product) => (
              <li key={product.id} className="flex items-center gap-3 py-2 text-sm">
                <ProductArt container="bottle" imageUrl={product.imageUrl} className="h-9 w-6 shrink-0 text-[#865432]" />
                <div className="min-w-0">
                  <BottleLabel product={product} />
                  <DrinkTags tags={product.tags} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  return (
    <div className="liquor-interior">
      {bottles === undefined && <h2 className="px-1 text-sm font-semibold">Spritförråd</h2>}
      {status}
      {bottles && (
        <FridgeShelf key={perPage} name="Spritförråd" items={bottles} perPage={perPage} emptyMessage={emptyMessage}
          renderItem={(product) => (
            <>
              <div className="fridge-art"><ProductArt container="bottle" imageUrl={product.imageUrl} className="h-full w-auto max-w-full" /></div>
              <div className="fridge-tag"><BottleLabel product={product} compact /></div>
            </>
          )} />
      )}
    </div>
  );
}

function BottleLabel({ product, compact }: { product: LiquorProduct; compact?: boolean }) {
  const counts = `${formatBottleCount(product.opened, "opened")}, ${formatBottleCount(product.unopened, "unopened")}`;
  return (
    <>
      <p className={cn("font-semibold wrap-anywhere", compact && "line-clamp-2")} title={compact ? product.name : undefined}>
        {product.name}
      </p>
      {compact ? (
        <p className="-mx-0.5 text-[0.6875rem] leading-tight text-muted-foreground tabular-nums" title={counts}>
          <span aria-hidden="true" className="inline-flex flex-wrap justify-center gap-x-0.5 tracking-tight">
            <span className="whitespace-nowrap">{product.opened} öpp</span>
            <span className="whitespace-nowrap">{product.unopened} oöpp</span>
          </span>
          <span className="sr-only">{counts}</span>
        </p>
      ) : <p className="text-xs text-muted-foreground tabular-nums">{counts}</p>}
    </>
  );
}
