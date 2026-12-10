import { useForm, useStore } from "@tanstack/react-form";
import { useId } from "react";
import type { Product } from "@klokkylen/contracts/catalogue";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { ProductPicker } from "~/catalogue/product-picker";
import { decimal, wholeNumber } from "~/shared/form-validation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Form } from "~/shared/ui/form";
import { FormInput } from "~/shared/ui/form-field";
import { amountText, minorAmount, receiptLine, type LineDraft } from "./receipt-draft";

export function purchasePriceError(value: string, quantity: string, line?: LineDraft) {
  if (line?.exactNet.trim()) return;
  const error = decimal(value, { label: "ett inköpspris", max: maxStockQuantity / 100, required: true });
  if (error) return error;
  const net = line
    ? receiptLine({ ...line, quantity, unitPrice: value }, false).submitted.netAmountMinor
    : Number(quantity) * (minorAmount(value) ?? 0);
  if (net > maxStockQuantity) return "Radbeloppet är för högt.";
}

type EntryProps = {
  onCancel: () => void;
  onSave: (product: Product, quantity: string, unitPrice: string, exactNet: string) => void;
} & (
  | { products: Product[]; product?: undefined }
  | { product: Product; line?: LineDraft; atLimit: boolean; onEdit?: () => void }
);

export function PurchaseLineEntry(props: EntryProps) {
  const id = useId();
  const manual = !props.product;
  const line = props.product ? props.line : undefined;
  const atLimit = props.product ? props.atLimit : false;
  const form = useForm({
    defaultValues: {
      productId: props.product?.id ?? "",
      quantity: line?.quantity ?? "",
      unitPrice: line?.unitPrice ?? amountText(props.product?.purchasePriceMinor),
      exactNet: line?.exactNet ?? "",
    },
    listeners: { onChange: props.product ? props.onEdit : undefined },
    onSubmit: ({ value }) => {
      const product = props.product ?? props.products.find(({ id }) => id === value.productId);
      if (product && !atLimit) props.onSave(product, value.quantity, value.unitPrice, value.exactNet);
    },
    onSubmitInvalid: ({ formApi }) => {
      const details = document.getElementById(`${id}-exact-net`);
      if (details instanceof HTMLDetailsElement && formApi.getFieldMeta("exactNet")?.errors.length) details.open = true;
    },
  });
  const selectedId = useStore(form.store, (state) => state.values.productId);
  const selected = props.product ?? props.products.find(({ id }) => id === selectedId);
  const unit = selected?.container === "can" ? "burk" : selected ? "flaska" : "enhet";
  const exact = useStore(form.store, (state) => Boolean(state.values.exactNet.trim()));

  return <Form className={manual ? "grid gap-3 rounded-xl border bg-card p-3 sm:p-4" : "mt-4 grid gap-3"}
    submit={() => form.handleSubmit()}>
    {!props.product && <form.Field name="productId" validators={{ onSubmit: ({ value }) =>
      props.products.some(({ id }) => id === value) ? undefined : "Välj en dryck.",
    }}>
      {(field) => <ProductPicker registerMissing id={`${id}-product`} field={field} products={props.products}
        label="Dryck" autoFocus onChange={(product) => {
          field.handleChange(product?.id ?? "");
          form.setFieldValue("unitPrice", amountText(product?.purchasePriceMinor));
          form.setFieldValue("exactNet", "");
          if (product) requestAnimationFrame(() => document.getElementById(`${id}-quantity`)?.focus());
        }} />}
    </form.Field>}
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[7rem_minmax(0,1fr)]">
      <form.Field name="quantity" validators={{ onSubmit: ({ value }) => wholeNumber(value, 1, maxStockQuantity) }}>
        {(field) => <FormInput field={field} id={`${id}-quantity`} label={line?.unitsPerPack ? "Antal förpackningar" : "Antal"} control={{
          className: "h-11 tabular-nums", inputMode: "numeric", "aria-required": true, autoFocus: !manual && !atLimit,
        }} />}
      </form.Field>
      {!exact && <form.Field name="unitPrice" validators={{ onSubmit: ({ value, fieldApi }) =>
        purchasePriceError(value, fieldApi.form.state.values.quantity, line && { ...line, exactNet: "" }),
      }}>
        {(field) => <FormInput field={field} label={`Inköpspris per ${unit}, exkl. pant (SEK)`}
          control={{ inputMode: "decimal", className: "h-11 tabular-nums", "aria-required": true }} />}
      </form.Field>}
    </div>
    <details id={`${id}-exact-net`} className="text-sm" open={Boolean(line?.exactNet.trim())}>
      <summary className="w-fit cursor-pointer font-medium text-primary">Exakt radbelopp</summary>
      <form.Field name="exactNet" validators={{ onSubmit: ({ value }) =>
        decimal(value, { label: "ett radbelopp", max: maxStockQuantity / 100 }),
      }}>
        {(field) => <FormInput field={field} label="Radbelopp exkl. pant (SEK)" className="mt-2"
          control={{ inputMode: "decimal", className: "h-11 tabular-nums" }} />}
      </form.Field>
    </details>
    {atLimit && <Alert variant="destructive">
      <AlertTitle>Inköpet kan innehålla högst 100 kvittorader.</AlertTitle>
    </Alert>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant={manual ? "ghost" : "outline"} className="h-11" onClick={props.onCancel}>Avbryt</Button>
      <Button type="submit" className="h-11" disabled={atLimit}>
        {manual ? "Lägg till" : "Spara och fortsätt"}
      </Button>
    </div>
  </Form>;
}
