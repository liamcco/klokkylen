import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { WishGroup } from "@klokkylen/contracts/wishes";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { wishRequest, wishesQuery } from "./api";

export function WishlistPage() {
  const wishes = useQuery(wishesQuery);
  return <>
    <header className="mb-5 border-b pb-4"><h1>Önskemål</h1></header>
    {wishes.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in önskemål…</p>}
    {wishes.isError && <Alert variant="destructive">
      <AlertTitle>{wishes.error.message}</AlertTitle>
      <Button variant="link" onClick={() => void wishes.refetch()}>Försök igen</Button>
    </Alert>}
    {wishes.data?.length === 0 && <p role="status" className="text-sm text-muted-foreground">Inga aktiva önskemål.</p>}
    {Boolean(wishes.data?.length) && <ul className="divide-y rounded-xl border bg-card px-4 sm:px-5">
      {wishes.data?.map((group) => <WishRow key={group.id} group={group} />)}
    </ul>}
  </>;
}

function WishRow({ group }: { group: WishGroup }) {
  const queryClient = useQueryClient();
  const archive = useMutation({
    mutationFn: () => wishRequest<{ id: string }>(`/${group.id}/archive`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: wishesQuery.queryKey }),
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
