import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { maxWishUrlLength } from "@klokkylen/contracts/wishes";
import { jsonRequest } from "~/shared/api";
import { AppDialog } from "~/shared/ui/dialog";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { wishRequest, wishesQuery } from "./api";

export function WishDialog() {
  const [open, setOpen] = useState(false);
  return <>
    <Button type="button" size="sm" className="px-1.5 sm:px-3" variant="outline" aria-haspopup="dialog"
      onClick={() => setOpen(true)}>Önska dryck</Button>
    <AppDialog open={open} onClose={() => setOpen(false)} title="Önska dryck">
      {open && <WishForm />}
    </AppDialog>
  </>;
}

function WishForm() {
  const [productUrl, setProductUrl] = useState("");
  const queryClient = useQueryClient();
  const submit = useMutation({
    mutationFn: (productUrl: string) => wishRequest<{ saved: true }>("/submit", jsonRequest("POST", { productUrl })),
    onSuccess: async () => {
      setProductUrl("");
      await queryClient.invalidateQueries({ queryKey: wishesQuery.queryKey });
    },
  });

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit.mutate(productUrl);
  }

  return <form onSubmit={send} className="grid justify-items-start gap-3 pb-3">
    <Label className="grid w-full gap-1.5">Produktlänk från Systembolaget
      <Input type="url" inputMode="url" maxLength={maxWishUrlLength} required value={productUrl} disabled={submit.isPending}
        onChange={(event) => { submit.reset(); setProductUrl(event.target.value); }} />
    </Label>
    {submit.isSuccess && <p role="status" className="text-sm text-primary">Önskemålet har skickats.</p>}
    {submit.isError && <p role="alert" className="text-sm text-destructive">{submit.error.message}</p>}
    <Button type="submit" disabled={submit.isPending || !productUrl.trim()}>Skicka önskemål</Button>
  </form>;
}
