import { useId, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutGrid, List, ScanBarcode } from "lucide-react";
import { shelves, type FridgeDrink } from "@klokkylen/contracts/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { Label } from "~/shared/ui/label";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { cn } from "~/shared/utils";
import { sessionQuery } from "~/auth/api";
import { fridgeQuery } from "./api";
import { drinkMeasurements, formatDrinkVolume, formatPrice, shelfLabels } from "~/catalogue/format";
import { WishDialog } from "~/wishes/wish-dialog";
import { FridgeScanner } from "./fridge-scanner";
import { ProductArt } from "./drink-art";
import { DrinkHeart } from "./drink-heart";
import { DrinkTags } from "./drink-tags";
import { EmptyReport, ReportedEmptyBadge } from "./empty-report";
import { FridgeShelf } from "./fridge-shelf";
import { LiquorCompartment } from "./liquor-compartment";

const wideFridge = "(min-width: 640px)";
const drinkSorts = {
  "price-asc": { field: "currentPriceMinor", direction: 1, label: "Pris, lägst först" },
  "price-desc": { field: "currentPriceMinor", direction: -1, label: "Pris, högst först" },
  "abv-asc": { field: "alcoholByVolume", direction: 1, label: "Alkoholhalt, lägst först" },
  "abv-desc": { field: "alcoholByVolume", direction: -1, label: "Alkoholhalt, högst först" },
} as const;

type DrinkSort = keyof typeof drinkSorts;

const availabilityLabels: Record<FridgeDrink["availability"], string> = {
  "In stock": "I lager",
  "Low stock": "Få kvar",
  "Sold out": "Slut",
};

function sortDrinks(drinks: FridgeDrink[], sort: DrinkSort) {
  const { field, direction } = drinkSorts[sort];
  return [...drinks].sort((left, right) => {
    const a = left[field];
    const b = right[field];
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return (a - b) * direction;
  });
}

function subscribeToWidth(update: () => void) {
  const media = window.matchMedia(wideFridge);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

function drinksPerPage() {
  return window.matchMedia(wideFridge).matches ? 5 : 3;
}

function priceLabel(drink: FridgeDrink) {
  return drink.currentPriceMinor === null ? "Pris saknas" : formatPrice(drink.currentPriceMinor);
}

export function FridgePage() {
  const [selected, setSelected] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [view, setView] = useState<"fridge" | "list">("fridge");
  const [sort, setSort] = useState<DrinkSort | "shelf">("shelf");
  const perPage = useSyncExternalStore(subscribeToWidth, drinksPerPage);
  const queryClient = useQueryClient();
  const query = useQuery(fridgeQuery);
  const { data: session } = useQuery(sessionQuery);
  const drink = query.data?.find(({ id }) => id === selected);

  function openScannedDrink(match: FridgeDrink) {
    const inFridge = queryClient.getQueryData(fridgeQuery.queryKey)?.some(({ id }) => id === match.id);
    queryClient.setQueryData(fridgeQuery.queryKey, (drinks = []) => inFridge
      ? drinks.map((drink) => drink.id === match.id ? match : drink)
      : [...drinks, match]);
    if (!inFridge) void queryClient.invalidateQueries({ queryKey: fridgeQuery.queryKey });
    setScanning(false);
    setSelected(match.id);
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Visning" className="flex w-fit gap-1 rounded-full bg-muted p-1">
          <Button size="sm" className="px-1.5 sm:px-3" variant={view === "fridge" ? "default" : "ghost"} aria-pressed={view === "fridge"}
            onClick={() => setView("fridge")}><LayoutGrid aria-hidden="true" className="hidden sm:block" />Kyl</Button>
          <Button size="sm" className="px-1.5 sm:px-3" variant={view === "list" ? "default" : "ghost"} aria-pressed={view === "list"}
            onClick={() => setView("list")}><List aria-hidden="true" className="hidden sm:block" />Lista</Button>
        </div>
        <div className="flex flex-wrap gap-1 sm:gap-2">
          <Button size="sm" className="px-1.5 sm:px-3" variant="outline" aria-haspopup="dialog" onClick={() => setScanning(true)}>
            <ScanBarcode aria-hidden="true" />
            Skanna
          </Button>
          <WishDialog />
        </div>
      </div>
      {view === "list" && (
        <Label className="mb-3 flex flex-wrap items-center gap-2">Sortera efter
          <NativeSelect value={sort} onChange={(event) => setSort(event.target.value as DrinkSort | "shelf")}>
            <NativeSelectOption value="shelf">Hyllplan</NativeSelectOption>
            {Object.entries(drinkSorts).map(([value, { label }]) => (
              <NativeSelectOption key={value} value={value}>{label}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Label>
      )}
      {query.isPending && <p role="status" className="py-4 text-muted-foreground">Läser in drycker…</p>}
      {query.isError && (
        <Alert variant="destructive">
          <AlertTitle>{query.error.message}</AlertTitle>
          <Button variant="link" className="w-fit px-0" onClick={() => void query.refetch()}>Försök igen</Button>
        </Alert>
      )}
      <div className={cn("grid grid-cols-1", view === "list" ? "gap-4" : "gap-2")}>
        {query.data && (
          <div className={view === "fridge" ? "fridge-shell" : undefined}>
            {view === "fridge" && <div className="fridge-light" aria-hidden="true" />}
            <div className={view === "fridge" ? "fridge-interior" : "grid gap-4"}>
              {view === "list" && sort !== "shelf" ? (
                <DrinkList id="sorted-drinks" title="Drycker" drinks={sortDrinks(query.data, sort)} onSelect={setSelected} />
              ) : shelves.map((shelf) => {
                const drinks = query.data.filter((drink) => drink.shelf === shelf);
                // An empty fridge still shows its first shelf, so it does not look broken.
                if (view === "fridge" && !drinks.length && (query.data.length > 0 || shelf !== shelves[0])) return null;
                return view === "fridge" ? (
                  <FridgeShelf key={`${shelf}-${perPage}`} name={shelfLabels[shelf]} items={drinks} perPage={perPage}
                    emptyMessage="Inga drycker på den här hyllan."
                    renderItem={(drink, pageIndex) => <DrinkSlot drink={drink} onSelect={setSelected} firstPage={pageIndex === 0} />} />
                ) : <DrinkList key={shelf} id={shelf} title={shelfLabels[shelf]} drinks={drinks} onSelect={setSelected}
                  emptyMessage="Inga drycker på den här hyllan." />;
              })}
            </div>
          </div>
        )}
        <LiquorCompartment view={view} perPage={perPage} admin={session?.admin === true} />
      </div>
      <AppDialog open={scanning || Boolean(drink)} centered={!scanning} onClose={() => { setScanning(false); setSelected(null); }}
        title={scanning ? "Skanna" : drink?.name ?? "Dryck"}
        description={scanning ? "Rikta kameran mot streckkoden på burken eller flaskan." : undefined}>
        {scanning ? <FridgeScanner onMatch={openScannedDrink} /> : drink && <DrinkDetails key={drink.id} drink={drink} />}
      </AppDialog>
    </>
  );
}

function DrinkDetails({ drink }: { drink: FridgeDrink }) {
  return <div className="grid gap-4 pb-5">
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex h-28 w-20 shrink-0 items-center justify-center rounded-lg bg-muted p-2 text-primary">
        <ProductArt container={drink.container} imageUrl={drink.imageUrl} className="h-full max-w-full" />
      </div>
      <div className="grid gap-1">
        <p className="text-lg font-semibold tabular-nums">{priceLabel(drink)}</p>
        <p>{availabilityLabels[drink.availability]}</p>
        <p className="text-sm text-muted-foreground">
          {drink.container === "can" ? "Burk" : "Flaska"}{drinkMeasurements(drink) && ` · ${drinkMeasurements(drink)}`}
        </p>
        <DrinkTags tags={drink.tags} />
      </div>
      <DrinkHeart drink={drink} />
    </div>
    {drink.description && <p className="whitespace-pre-wrap wrap-anywhere text-sm">{drink.description}</p>}
    {drink.productUrl && <a href={drink.productUrl} target="_blank" rel="noreferrer"
      className="w-fit text-sm font-medium text-primary underline underline-offset-4">Visa produktsidan</a>}
    <EmptyReport drink={drink} />
  </div>;
}

function DrinkSlot({ drink, onSelect, firstPage }: { drink: FridgeDrink; onSelect: (id: string) => void; firstPage: boolean }) {
  const badgeId = useId();
  const soldOut = drink.availability === "Sold out";
  const isCan = drink.container === "can";
  const volume = drink.volumeMl;
  return (
    <div className="relative flex h-full min-w-0 flex-col">
      <div className="relative">
        <div className={cn("fridge-art w-full", soldOut && "opacity-35 grayscale")}>
          <ProductArt container={drink.container} imageUrl={drink.imageUrl} className="h-full w-auto max-w-full"
            loading={isCan ? "eager" : "lazy"} fetchPriority={isCan && !firstPage ? "low" : undefined} />
        </div>
        <div id={badgeId} className="pointer-events-none absolute inset-0">
          {drink.availability !== "In stock" && (
            <Badge className={cn("absolute top-1 right-0 px-1.5", soldOut ? "bg-foreground text-card" : "border-amber-200 bg-amber-50 text-amber-950")}>
              {availabilityLabels[drink.availability]}
            </Badge>
          )}
          {volume !== null && volume > 330 && (
            <Badge variant="outline" className="absolute bottom-1 left-0 bg-card px-1.5 tabular-nums">{formatDrinkVolume(volume)}</Badge>
          )}
          {drink.reportedEmpty && <span className="absolute right-0 bottom-1"><ReportedEmptyBadge /></span>}
        </div>
      </div>
      <div className={cn("fridge-tag flex flex-col gap-0.5", soldOut && "border-t-border text-muted-foreground")}>
        <p className="line-clamp-2 font-semibold wrap-anywhere">{drink.name}</p>
        <p className={cn("mt-auto font-medium tabular-nums", !soldOut && "text-primary")}>{priceLabel(drink)}</p>
      </div>
      <DrinkDetailsTrigger drink={drink} onSelect={onSelect} describedBy={badgeId} />
    </div>
  );
}

function DrinkDetailsTrigger({ drink, onSelect, describedBy }: {
  drink: FridgeDrink;
  onSelect: (id: string) => void;
  describedBy?: string;
}) {
  return <button type="button" aria-haspopup="dialog" aria-label={`Visa ${drink.name}`}
    aria-describedby={describedBy}
    onClick={() => onSelect(drink.id)}
    className="absolute inset-0 cursor-pointer rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" />;
}

function DrinkList({ id, title, drinks, onSelect, emptyMessage = "Inga drycker i kylen." }: {
  id: string;
  title: string;
  drinks: FridgeDrink[];
  onSelect: (id: string) => void;
  emptyMessage?: string;
}) {
  return (
    <section aria-labelledby={id} className="rounded-xl border bg-card px-4 py-3">
      <h2 id={id} className="text-sm font-semibold">{title}</h2>
      {drinks.length === 0 && <p className="py-2 text-sm text-muted-foreground">{emptyMessage}</p>}
      <ul className="divide-y">
        {drinks.map((drink) => (
          <li key={drink.id} className="flex items-center gap-3 py-2 text-sm">
            <div className="relative flex min-w-0 flex-1 items-center gap-3">
              <ProductArt container={drink.container} imageUrl={drink.imageUrl} loading={drink.container === "can" ? "eager" : "lazy"} className={cn(
                "h-9 w-6 shrink-0 text-primary/75",
                drink.availability === "Sold out" && "opacity-35 grayscale",
              )} />
              <div className="min-w-0 flex-1">
                <p className={cn("break-words font-medium", drink.availability === "Sold out" && "text-muted-foreground")}>{drink.name}</p>
                <p className="flex flex-wrap items-center text-xs font-medium">
                  {availabilityLabels[drink.availability]}{drink.reportedEmpty && <ReportedEmptyBadge />}
                </p>
                {drinkMeasurements(drink) && <p className="text-muted-foreground">{drinkMeasurements(drink)}</p>}
                <DrinkTags tags={drink.tags} />
              </div>
              <span className="shrink-0 tabular-nums">{priceLabel(drink)}</span>
              <DrinkDetailsTrigger drink={drink} onSelect={onSelect} />
            </div>
            <DrinkHeart drink={drink} />
          </li>
        ))}
      </ul>
    </section>
  );
}
