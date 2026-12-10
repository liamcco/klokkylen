import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BelowMinimumDrink, WishedProduct } from "@klokkylen/contracts/shopping-list";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { wishRequest } from "~/wishes/api";
import { shoppingListQuery } from "./api";

export function ShoppingListPage() {
  const list = useQuery(shoppingListQuery);
  return <>
    <header className="mb-5 border-b pb-4"><h1>Att köpa</h1></header>
    {list.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in Att köpa…</p>}
    {list.isError && <Alert variant="destructive">
      <AlertTitle>{list.error.message}</AlertTitle>
      <Button variant="link" onClick={() => void list.refetch()}>Försök igen</Button>
    </Alert>}
    {list.data && <div className="grid gap-8">
      <section aria-labelledby="below-minimum">
        <h2 id="below-minimum" className="mb-3">Under miniminivå</h2>
        {list.data.belowMinimum.length === 0
          ? <p role="status" className="text-sm text-muted-foreground">Inga drycker är på eller under sin miniminivå.</p>
          : <ul className="divide-y rounded-xl border bg-card px-4 sm:px-5">
            {list.data.belowMinimum.map((drink) => <BelowMinimumRow key={drink.productId} drink={drink} />)}
          </ul>}
      </section>
      <section aria-labelledby="wishes">
        <h2 id="wishes" className="mb-3">Önskemål</h2>
        {list.data.wishes.length === 0
          ? <p role="status" className="text-sm text-muted-foreground">Inga aktiva önskemål.</p>
          : <ul className="divide-y rounded-xl border bg-card px-4 sm:px-5">
            {list.data.wishes.map((group) => <WishRow key={group.id} group={group} />)}
          </ul>}
      </section>
    </div>}
  </>;
}

function BelowMinimumRow({ drink }: { drink: BelowMinimumDrink }) {
  const unit = drink.kind === "liquor" ? "ml" : "st";
  return <li className="flex flex-wrap items-center justify-between gap-3 py-4">
    <div className="min-w-0">
      <p className="font-medium wrap-anywhere">{drink.name}</p>
      <p className="text-sm text-muted-foreground">
        Saldo {drink.balance} {unit}, miniminivå {drink.minLevel} {unit}{drink.parLevel !== null && `, påfyllningsnivå ${drink.parLevel} ${unit}`}
      </p>
    </div>
    {drink.suggestedQuantity !== null &&
      <p className="text-sm font-medium tabular-nums">{drink.suggestedQuantity > 0 ? `Köp ${drink.suggestedQuantity} ${unit}` : "Påfyllningsnivån är uppnådd"}</p>}
  </li>;
}

function WishRow({ group }: { group: WishedProduct }) {
  const queryClient = useQueryClient();
  const archive = useMutation({
    mutationFn: () => wishRequest<{ id: string }>(`/${group.id}/archive`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: shoppingListQuery.queryKey }),
  });
  const slug = new URL(group.productUrl).pathname.split("/")[3] ?? "";
  const name = slug.replace(new RegExp(`(?:^|-)${group.productNumber}$`), "").replaceAll("-", " ");
  return <li className="grid gap-2 py-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <a href={group.productUrl} target="_blank" rel="noreferrer"
          className="font-medium wrap-anywhere text-primary underline underline-offset-4 first-letter:uppercase">
          {name || `Produkt ${group.productNumber}`} hos Systembolaget
        </a>
        <p className="text-sm text-muted-foreground">{group.memberCount} {group.memberCount === 1 ? "medlem" : "medlemmar"}</p>
      </div>
      <Button type="button" variant="outline" disabled={archive.isPending} onClick={() => archive.mutate()}>Arkivera</Button>
    </div>
    {archive.isError && <p role="alert" className="text-sm text-destructive">{archive.error.message}</p>}
  </li>;
}
