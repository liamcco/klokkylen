import { useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LayoutGrid, List } from "lucide-react";
import { shelves, type FridgeDrink } from "../../../../shared/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { cn } from "~/shared/utils";
import { catalogueRequest } from "../catalogue/api";
import { drinkMeasurements, formatPrice, shelfLabels } from "../catalogue/format";
import { DrinkArt } from "./drink-art";
import { FridgeShelf } from "./fridge-shelf";
import { LiquorDrawer } from "./liquor-drawer";

const wideFridge = "(min-width: 640px)";

function subscribeToWidth(update: () => void) {
  const media = window.matchMedia(wideFridge);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

function drinksPerPage() {
  return window.matchMedia(wideFridge).matches ? 5 : 3;
}

function priceLabel(drink: FridgeDrink) {
  return drink.currentPriceMinor === null ? "No price set" : formatPrice(drink.currentPriceMinor);
}

export function FridgePage() {
  const [view, setView] = useState<"fridge" | "list">("fridge");
  const perPage = useSyncExternalStore(subscribeToWidth, drinksPerPage);
  const query = useQuery({
    queryKey: ["fridge"],
    queryFn: ({ signal }) => catalogueRequest<FridgeDrink[]>("/fridge", { signal }),
  });

  return (
    <main className="page-shell max-w-[62rem]">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1>Klokkylen</h1>
        <nav aria-label="Administration" className="flex flex-wrap gap-2">
          <Link to="/admin/products" className={buttonVariants({ variant: "outline" })}>Product catalogue</Link>
          <Link to="/admin/stock-records" className={buttonVariants({ variant: "outline" })}>Stock records</Link>
          <Link to="/admin/liquor" className={buttonVariants({ variant: "outline" })}>Liquor</Link>
          <Link to="/admin/inventory" search={{ range: "30" }} className={buttonVariants({ variant: "outline" })}>Inventory</Link>
        </nav>
      </header>
      <div role="group" aria-label="Display" className="mb-3 flex w-fit gap-1 rounded-full bg-muted p-1">
        <Button size="sm" variant={view === "fridge" ? "default" : "ghost"} aria-pressed={view === "fridge"}
          onClick={() => setView("fridge")}><LayoutGrid />Fridge</Button>
        <Button size="sm" variant={view === "list" ? "default" : "ghost"} aria-pressed={view === "list"}
          onClick={() => setView("list")}><List />List</Button>
      </div>
      {query.isPending && <p role="status" className="py-4 text-muted-foreground">Loading drinks…</p>}
      {query.isError && (
        <Alert variant="destructive">
          <AlertTitle>{query.error.message}</AlertTitle>
          <Button variant="link" className="w-fit px-0" onClick={() => void query.refetch()}>Retry</Button>
        </Alert>
      )}
      <div className={view === "list" ? "grid gap-4" : undefined}>
        {query.data && (
          <div className={view === "fridge" ? "fridge-shell" : undefined}>
            {view === "fridge" && <div className="fridge-light" aria-hidden="true" />}
            <div className={view === "fridge" ? "fridge-interior" : "grid gap-4"}>
              {shelves.map((shelf) => {
                const drinks = query.data.filter((drink) => drink.shelf === shelf);
                return view === "fridge" ? (
                  <FridgeShelf key={`${shelf}-${perPage}`} name={shelfLabels[shelf]} items={drinks} perPage={perPage}
                    emptyMessage="No drinks on this shelf." renderItem={(drink) => <DrinkSlot drink={drink} />} />
                ) : <DrinkList key={shelf} shelf={shelf} drinks={drinks} />;
              })}
            </div>
          </div>
        )}
        <LiquorDrawer view={view} perPage={perPage} />
      </div>
    </main>
  );
}

function DrinkSlot({ drink }: { drink: FridgeDrink }) {
  const soldOut = drink.availability === "Sold out";
  return (
    <>
      <div className={cn("fridge-art", soldOut && "opacity-35 grayscale")}>
        <DrinkArt container={drink.container} className="h-full w-auto max-w-full" />
      </div>
      <div className={cn("fridge-tag", soldOut && "border-t-border text-muted-foreground")}>
        <p className="break-words font-semibold">{drink.name}</p>
        <p className={cn("font-medium tabular-nums", !soldOut && "text-primary")}>{priceLabel(drink)}</p>
        <p className="font-medium">{drink.availability}</p>
        {drinkMeasurements(drink) && <p className="text-muted-foreground">{drinkMeasurements(drink)}</p>}
      </div>
    </>
  );
}

function DrinkList({ shelf, drinks }: { shelf: FridgeDrink["shelf"]; drinks: FridgeDrink[] }) {
  return (
    <section aria-labelledby={shelf} className="rounded-xl border bg-card px-4 py-3">
      <h2 id={shelf} className="text-sm font-semibold">{shelfLabels[shelf]}</h2>
      {drinks.length === 0 && <p className="py-2 text-sm text-muted-foreground">No drinks on this shelf.</p>}
      <ul className="divide-y">
        {drinks.map((drink) => (
          <li key={drink.id} className="flex items-center gap-3 py-2 text-sm">
            <DrinkArt container={drink.container} className={cn(
              "h-9 w-6 shrink-0 text-primary/75",
              drink.availability === "Sold out" && "opacity-35 grayscale",
            )} />
            <div className="min-w-0 flex-1">
              <p className={cn("break-words font-medium", drink.availability === "Sold out" && "text-muted-foreground")}>{drink.name}</p>
              <p className="text-xs font-medium">{drink.availability}</p>
              {drinkMeasurements(drink) && <p className="text-muted-foreground">{drinkMeasurements(drink)}</p>}
            </div>
            <span className="tabular-nums">{priceLabel(drink)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
