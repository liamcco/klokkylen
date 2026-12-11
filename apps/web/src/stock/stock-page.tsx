import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { Product } from "@klokkylen/contracts/catalogue";
import { productsQuery } from "~/catalogue/api";
import { LiquorPage } from "~/liquor/liquor-page";
import { pageQueryRefresh } from "~/shared/page-query";
import { Alert, AlertDescription, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { CountForm } from "~/stock-counts/count-form";
import { StockPurchaseForm } from "~/stock-purchases/stock-purchase-form";

type Creation = "count" | "stock-purchase";

export function StockPage() {
  const navigate = useNavigate();
  const [creating, setCreating] = useState<Creation | null>(null);
  const products = useQuery(productsQuery);
  const close = () => setCreating(null);
  // A saved record opens in Händelser, where the log shows it with the rest.
  const openRecord = (kind: Creation, id: string) => void navigate({ to: "/admin/records", search: { record: { kind, id } } });

  return <>
    <header className="mb-6 grid gap-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between">
      <h1>Lager</h1>
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button variant="outline" className="h-11" aria-haspopup="dialog" onClick={() => setCreating("count")}>Ny inventering</Button>
        <Button className="h-11" aria-haspopup="dialog" onClick={() => setCreating("stock-purchase")}>Registrera inköp</Button>
      </div>
    </header>
    <div className="grid gap-8">
      <DrinkOverview />
      <section aria-labelledby="stock-liquor">
        <h2 id="stock-liquor" className="mb-2 text-lg font-semibold">Sprit</h2>
        <LiquorPage />
      </section>
    </div>
    <AppDialog open={creating !== null} onClose={close} wide title={creating === "count" ? "Ny inventering" : "Registrera inköp"}>
      {!products.data && <p role="status">Läser in produktkatalogen…</p>}
      {creating === "count" && products.data && <CountForm catalogue={products.data} onCancel={close}
        onSave={(id) => openRecord("count", id)} />}
      {creating === "stock-purchase" && products.data && <StockPurchaseForm catalogue={products.data} onCancel={close}
        onSave={(id) => openRecord("stock-purchase", id)} />}
    </AppDialog>
  </>;
}

type Drink = Product & { expectedStock: number };

const containerSections = [
  { container: "can", title: "Burkar" },
  { container: "bottle", title: "Flaskor" },
] as const;

function DrinkOverview() {
  const products = useQuery({ ...productsQuery, refetchInterval: pageQueryRefresh.refetchInterval });
  const drinks = (products.data?.products ?? [])
    .filter((product): product is Drink => product.kind === "unit" && product.active && product.expectedStock !== null)
    .sort((a, b) => a.name.localeCompare(b.name, "sv"));
  const negative = drinks.filter((drink) => drink.expectedStock < 0);
  const sections = [
    ...containerSections.map(({ container, title }) => ({ title, drinks: drinks.filter((drink) => drink.container === container) })),
    { title: "Övrigt", drinks: drinks.filter((drink) => !drink.container) },
  ].filter((section) => section.drinks.length > 0);

  return <>
    {products.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in lagret…</p>}
    {products.isError && <Alert variant="destructive">
      <AlertTitle>{products.error.message}</AlertTitle>
      <Button variant="link" onClick={() => void products.refetch()}>Försök igen</Button>
    </Alert>}
    {negative.length > 0 && <Alert variant="destructive" className="mb-6">
      <AlertTitle>Negativt saldo: {negative.map((drink) => `${drink.name} (${drink.expectedStock})`).join(", ")}</AlertTitle>
      <AlertDescription>Saldot ska inte kunna understiga noll. Gör en inventering för att rätta det.</AlertDescription>
    </Alert>}
    {products.data && !drinks.length && <p className="text-sm text-muted-foreground">Inga burkar eller flaskor i katalogen.</p>}
    <div className="grid gap-6">
      {sections.map(({ title, drinks }) => <section key={title} aria-labelledby={`stock-${title}`}>
        <h2 id={`stock-${title}`} className="mb-2 text-lg font-semibold">{title}</h2>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {drinks.map((drink) => <DrinkRow key={drink.id} drink={drink} />)}
        </ul>
      </section>)}
    </div>
  </>;
}

/** Whether the balance has reached the minimum level, which is when Att köpa lists the drink. */
const atMinimum = (balance: number, minLevel: number | null) => minLevel !== null && balance <= minLevel;

function DrinkRow({ drink }: { drink: Drink }) {
  const { name, expectedStock: balance, minLevel, parLevel } = drink;
  const low = atMinimum(balance, minLevel);
  return <li className="flex items-center gap-3 p-4 sm:px-5">
    <div className="min-w-0 flex-1">
      <span className="block font-semibold wrap-anywhere">{name}</span>
      <span className="block text-sm text-muted-foreground">
        {minLevel === null && parLevel === null ? "Ingen miniminivå" : <>
          {minLevel !== null && `Min ${minLevel}`}
          {minLevel !== null && parLevel !== null && " · "}
          {parLevel !== null && `Påfyllning ${parLevel}`}
        </>}
      </span>
    </div>
    {low && <Badge variant="destructive">{balance < 0 ? "Negativt" : balance === 0 ? "Slut" : "Lågt"}</Badge>}
    <span className="min-w-12 text-right text-2xl font-semibold tabular-nums" aria-label={`${balance} st`}>
      {balance}<span aria-hidden="true" className="ml-1 text-sm font-normal text-muted-foreground">st</span>
    </span>
  </li>;
}
