import { useForm } from "@tanstack/react-form";
import { useId } from "react";
import type { Product } from "@klokkylen/contracts/catalogue";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { ProductPicker } from "~/catalogue/product-picker";
import { wholeNumber } from "~/shared/form-validation";
import { Button } from "~/shared/ui/button";
import { Form } from "~/shared/ui/form";
import { FormInput } from "~/shared/ui/form-field";

export function NewCountEntry({ drinks, onAdd, onCancel }: {
  drinks: Product[];
  onAdd: (drink: Product, quantity: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const form = useForm({
    defaultValues: { productId: "", quantity: "" },
    onSubmit: ({ value }) => {
      const drink = drinks.find(({ id }) => id === value.productId);
      if (drink) onAdd(drink, value.quantity);
    },
  });

  return <Form className="grid gap-3 rounded-xl border bg-card p-3 sm:p-4" submit={() => form.handleSubmit()}>
    <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-start gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
      <form.Field name="productId" validators={{ onSubmit: ({ value }) =>
        drinks.some(({ id }) => id === value) ? undefined : "Välj en dryck.",
      }}>
        {(field) => <ProductPicker id={`${id}-product`} field={field} products={drinks} label="Dryck" autoFocus
          onChange={(product) => {
            field.handleChange(product?.id ?? "");
            if (product) requestAnimationFrame(() => document.getElementById(`${id}-quantity`)?.focus());
          }} />}
      </form.Field>
      <form.Field name="quantity" validators={{ onSubmit: ({ value }) => wholeNumber(value, 0, maxStockQuantity) }}>
        {(field) => <FormInput field={field} id={`${id}-quantity`} label="Antal"
          control={{ className: "h-11 tabular-nums", inputMode: "numeric", "aria-required": true }} />}
      </form.Field>
    </div>
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="ghost" className="h-11" onClick={onCancel}>Avbryt</Button>
      <Button type="submit" className="h-11">Lägg till</Button>
    </div>
  </Form>;
}
