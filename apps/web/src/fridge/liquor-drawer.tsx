import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import type { LiquorProduct } from "@klokkylen/contracts/liquor";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { liquorProductsQuery } from "~/liquor/api";
import { formatBottleCount } from "~/liquor/format";
import { ProductArt } from "./drink-art";
import { DrinkTags } from "./drink-tags";
import { FridgeShelf } from "./fridge-shelf";

export function LiquorDrawer({ view, perPage }: { view: "fridge" | "list"; perPage: number }) {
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
    <details className="liquor-drawer group" open>
      <summary className="liquor-drawer-front">
        <span aria-hidden="true" className="liquor-drawer-handle" />
        Spritförråd
        <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
      </summary>
      <div className="liquor-drawer-interior">
        {status}
        {bottles && (
          <FridgeShelf key={perPage} name="Sprit" items={bottles} perPage={perPage} emptyMessage={emptyMessage}
            renderItem={(product) => (
              <>
                <div className="fridge-art"><ProductArt container="bottle" imageUrl={product.imageUrl} className="h-full w-auto max-w-full" /></div>
                <div className="fridge-tag"><BottleLabel product={product} /></div>
              </>
            )} />
        )}
      </div>
    </details>
  );
}

function BottleLabel({ product }: { product: LiquorProduct }) {
  return (
    <>
      <p className="break-words font-semibold">{product.name}</p>
      <p className="text-xs text-muted-foreground tabular-nums">{formatBottleCount(product.opened, "opened")}, {formatBottleCount(product.unopened, "unopened")}</p>
    </>
  );
}
