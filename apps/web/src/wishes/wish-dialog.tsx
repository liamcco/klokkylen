import { useState } from "react";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { maxWishUrlLength, parseSystembolagetProduct } from "@klokkylen/contracts/wishes";
import { jsonRequest } from "~/shared/api";
import { AppDialog } from "~/shared/ui/dialog";
import { Button } from "~/shared/ui/button";
import { Form } from "~/shared/ui/form";
import { FormInput } from "~/shared/ui/form-field";
import { shoppingListQuery } from "~/shopping-list/api";
import { wishRequest } from "./api";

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
  const queryClient = useQueryClient();
  const submit = useMutation({
    mutationFn: (productUrl: string) => wishRequest<{ saved: true }>("/submit", jsonRequest("POST", { productUrl })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: shoppingListQuery.queryKey });
    },
  });

  const form = useForm({
    defaultValues: { productUrl: "" },
    onSubmit: ({ value, formApi }) => submit.mutate(value.productUrl, { onSuccess: () => formApi.reset() }),
  });

  return <Form submit={() => form.handleSubmit()} className="grid justify-items-start gap-3 pb-3">
    <form.Field name="productUrl" listeners={{ onChange: () => submit.reset() }} validators={{ onSubmit: ({ value }) =>
      parseSystembolagetProduct(value) ? undefined : "Ange en produktlänk från Systembolaget.",
    }}>
      {(field) => <FormInput field={field} label="Produktlänk från Systembolaget"
        control={{ type: "url", inputMode: "url", maxLength: maxWishUrlLength, disabled: submit.isPending, "aria-required": true }} />}
    </form.Field>
    {submit.isSuccess && <p role="status" className="text-sm text-primary">Önskemålet har skickats.</p>}
    {submit.isError && <p role="alert" className="text-sm text-destructive">{submit.error.message}</p>}
    <Button type="submit" disabled={submit.isPending}>Skicka önskemål</Button>
  </Form>;
}
