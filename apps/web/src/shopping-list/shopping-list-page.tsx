import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { BelowMinimumDrink, WishedProduct } from "@klokkylen/contracts/shopping-list";
import { formatCentilitres } from "~/liquor/format";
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
      <BelowMinimumList drinks={list.data.belowMinimum} />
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

/** A shopping checklist. Ticks live only in this page's state, so they reset on reload. */
function BelowMinimumList({ drinks }: { drinks: BelowMinimumDrink[] }) {
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  if (drinks.length === 0) return <p role="status" className="text-sm text-muted-foreground">Inga drycker är på eller under sin miniminivå.</p>;
  const toggle = (id: string) => setDone((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const checked = drinks.filter(({ productId }) => done.has(productId)).length;
  return <section aria-label="Att köpa" className="grid gap-2">
    <p role="status" className="px-1 text-sm text-muted-foreground tabular-nums">{checked} av {drinks.length} klara</p>
    <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {drinks.map((drink) => <BelowMinimumRow key={drink.productId} drink={drink}
        checked={done.has(drink.productId)} onToggle={() => toggle(drink.productId)} />)}
    </ul>
  </section>;
}

function BelowMinimumRow({ drink, checked, onToggle }: { drink: BelowMinimumDrink; checked: boolean; onToggle: () => void }) {
  const liquor = drink.kind === "liquor";
  const amount = (value: number) => liquor ? formatCentilitres(value) : `${value} st`;
  return <li>
    <label className={`flex min-h-16 cursor-pointer items-center gap-3 px-4 py-3 hover:bg-muted/55 has-focus-visible:bg-muted/55 sm:px-5 ${checked ? "text-muted-foreground" : ""}`}>
      <input type="checkbox" checked={checked} onChange={onToggle} className="size-6 shrink-0 accent-primary" />
      <span className="min-w-0 flex-1">
        <span className={`block font-medium wrap-anywhere ${checked ? "line-through" : ""}`}>{drink.name}</span>
        <span className="block text-sm text-muted-foreground tabular-nums">
          Saldo {amount(drink.balance)}{drink.suggestedQuantity === null && ` · min ${amount(drink.minLevel)}`}
        </span>
      </span>
      {drink.suggestedQuantity !== null &&
        <span className={`shrink-0 text-right text-sm font-semibold tabular-nums ${checked ? "line-through" : ""}`}>
          {drink.suggestedQuantity > 0 ? `Köp ${amount(drink.suggestedQuantity)}` : "Nivån uppnådd"}
        </span>}
    </label>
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
