import { useForm, useStore } from "@tanstack/react-form";
import { useMutation } from "@tanstack/react-query";
import { containers, defaultLiquorSellingPriceMinor, defaultPourMl, maxPourMl, maxProductDescriptionLength, maxProductImageUrlLength, maxProductUrlLength, matchesProductImageSource, productImageSource, shelves } from "@klokkylen/contracts/catalogue";
import type { Product, ProductDetails } from "@klokkylen/contracts/catalogue";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { decimal, requiredText, wholeNumber } from "~/shared/form-validation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { FieldDescription } from "~/shared/ui/field";
import { Form } from "~/shared/ui/form";
import { FormField, FormInput, FormTextarea } from "~/shared/ui/form-field";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { Separator } from "~/shared/ui/separator";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { catalogueRequest, jsonRequest } from "./api";
import { BarcodeField, barcodeProblem } from "./barcode-field";
import { readOptionalDecimal, readPriceFields, shelfLabels } from "./format";
import { SellingPriceInput, sellingPriceError } from "./price-fields";
import { TagField } from "./tag-field";

function urlError(value: string, imageSource?: ReturnType<typeof productImageSource>) {
  if (!value.trim()) return;
  const url = URL.parse(value.trim());
  if (!url || url.username || url.password || (url.protocol !== "https:" && (imageSource || url.protocol !== "http:"))) {
    return imageSource ? "Ange en direkt bildlänk med HTTPS." : "Ange en giltig produktlänk med HTTPS eller HTTP.";
  }
  if (imageSource && !matchesProductImageSource(url, imageSource)) {
    return `Ange en direkt bildlänk från ${imageSource} eller Open Food Facts.`;
  }
}

export function ProductForm({ product, draft, today, refresh, onSave, onCancel }: {
  product?: Product;
  /** Starting values for a new product, such as a scanned barcode and its Open Food Facts details. */
  draft?: Partial<ProductDetails>;
  today: string;
  refresh: (id: string) => Promise<void>;
  onSave: (id: string) => void;
  onCancel: () => void;
}) {
  const initial = product ?? draft;
  const initialShelf: NonNullable<ProductDetails["shelf"]> | "" = initial?.shelf ?? "";
  const defaultValues = {
    name: initial?.name ?? "",
    description: initial?.description ?? "",
    kind: initial?.kind ?? "unit",
    shelf: initialShelf,
    container: initial?.container ?? "can",
    volume: initial?.volumeMl == null ? "" : String(initial.volumeMl / 10),
    abv: initial?.alcoholByVolume?.toString() ?? "",
    purchasePrice: initial?.purchasePriceMinor == null ? "" : (initial.purchasePriceMinor / 100).toFixed(2),
    minLevel: initial?.minLevel?.toString() ?? "",
    parLevel: initial?.parLevel?.toString() ?? "",
    imageUrl: initial?.imageUrl ?? "",
    productUrl: initial?.productUrl ?? "",
    barcodes: initial?.barcodes ?? [],
    barcodeDraft: "",
    tags: initial?.tags ?? [],
    pourCl: String((initial?.pourMl ?? defaultPourMl) / 10),
    amount: product?.kind === "liquor" ? ((product.currentPriceMinor ?? defaultLiquorSellingPriceMinor) / 100).toFixed(2) : "",
  };
  const save = useMutation({
    mutationFn: async (data: typeof defaultValues) => {
      const isUnit = data.kind === "unit";
      const volumeCl = readOptionalDecimal(data.volume, "dryckens volym", 1);
      const defaultPurchasePrice = readOptionalDecimal(data.purchasePrice, "ett inköpspris", 2);
      const defaultPurchasePriceMinor = defaultPurchasePrice === null ? null : Math.round(defaultPurchasePrice * 100);
      const barcode = data.barcodeDraft.trim();
      const details: Omit<ProductDetails, "purchasePriceMinor"> & { purchasePriceMinor?: number | null } = {
        name: data.name,
        description: data.description.trim() || null,
        kind: data.kind,
        shelf: isUnit ? data.shelf || null : null,
        container: isUnit ? data.container : null,
        volumeMl: volumeCl === null ? null : Math.round(volumeCl * 10),
        alcoholByVolume: readOptionalDecimal(data.abv, "en alkoholhalt", 2),
        minLevel: isUnit && data.minLevel.trim() ? Number(data.minLevel) : null,
        parLevel: isUnit && data.parLevel.trim() ? Number(data.parLevel) : null,
        imageUrl: data.imageUrl.trim() || null,
        productUrl: data.productUrl.trim() || null,
        barcodes: barcode ? [...data.barcodes, barcode] : data.barcodes,
        tags: data.tags,
        pourMl: isUnit ? null : Math.round((readOptionalDecimal(data.pourCl, "shotstorleken", 1) ?? defaultPourMl / 10) * 10),
        purchasePriceMinor: defaultPurchasePriceMinor === product?.purchasePriceMinor ? undefined : defaultPurchasePriceMinor,
      };
      if (!product) {
        return catalogueRequest<{ id: string }>("", jsonRequest("POST", {
          ...details,
          initialPrice: readPriceFields({ amount: data.amount, effectiveDate: today }),
        }));
      }
      const saved = await catalogueRequest<{ id: string }>("/" + product.id, jsonRequest("PUT", details));
      // A changed price per shot is a new price record, effective today.
      if (!isUnit && data.amount !== defaultValues.amount) {
        const price = readPriceFields({ amount: data.amount, effectiveDate: today });
        await submitInventoryOperation("price/" + product.id, price,
          (request) => catalogueRequest("/" + product.id + "/prices", request));
      }
      return saved;
    },
    onSuccess: ({ id }) => refresh(id),
  });
  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => save.mutate(value, { onSuccess: ({ id }) => onSave(id) }),
  });
  const kind = useStore(form.store, (state) => state.values.kind);
  const shelf = useStore(form.store, (state) => state.values.shelf);
  const abv = useStore(form.store, (state) => state.values.abv);
  const isUnit = kind === "unit";
  const hasAlcohol = Number(abv.trim().replace(",", ".")) > 0;
  const imageSource = productImageSource(kind, hasAlcohol ? 1 : null);

  return (
    <Form submit={() => form.handleSubmit()}>
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-5">
        <div className="grid gap-4">
          <form.Field name="name" validators={{ onSubmit: ({ value }) => requiredText(value, "Ange ett produktnamn.") }}>
            {(field) => <FormInput field={field} label="Namn" control={{ maxLength: 160, "aria-required": true }} />}
          </form.Field>
          <form.Field name="description">
            {(field) => <FormTextarea field={field} label="Beskrivning (valfri)" control={{ rows: 2, maxLength: maxProductDescriptionLength }} />}
          </form.Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <form.Field name="kind">
              {(field) => <FormField field={field} label="Typ">
                {(control) => <NativeSelect {...control} className="w-full" value={field.state.value} onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value as ProductDetails["kind"])}>
                  <NativeSelectOption value="unit">Säljs per burk eller flaska</NativeSelectOption>
                  <NativeSelectOption value="liquor">Sprit</NativeSelectOption>
                </NativeSelect>}
              </FormField>}
            </form.Field>
            {isUnit && <form.Field name="container">
              {(field) => <FormField field={field} label="Förpackning">
                {(control) => <NativeSelect {...control} className="w-full" value={field.state.value} onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value as NonNullable<ProductDetails["container"]>)}>
                  {containers.map((item) => <NativeSelectOption key={item} value={item}>{item === "can" ? "Burk" : "Flaska"}</NativeSelectOption>)}
                </NativeSelect>}
              </FormField>}
            </form.Field>}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <form.Field name="volume" validators={{ onSubmit: ({ value }) =>
              decimal(value, { label: "en volym i cl", places: 1, min: 0.1, max: 214748364.7, required: !isUnit }),
            }}>
              {(field) => <FormInput field={field} label="Volym (cl)" control={{ inputMode: "decimal", placeholder: "33" }} />}
            </form.Field>
            <form.Field name="abv" validators={{ onSubmit: ({ value }) =>
              decimal(value, { label: "en alkoholhalt mellan 0 och 100 %", max: 100, required: isUnit && shelf === "alcohol-free" }),
            }} listeners={{ onChange: ({ value }) => {
              if (shelf === "alcohol-free" && Number(value.trim().replace(",", ".")) > 0) form.setFieldValue("shelf", "");
            } }}>
              {(field) => <FormInput field={field} label="Alkoholhalt (%)"
                descriptionId={isUnit && shelf === "alcohol-free" ? "shelf-hint" : undefined}
                control={{ inputMode: "decimal", placeholder: "4.5", "aria-required": isUnit && shelf === "alcohol-free" }} />}
            </form.Field>
          </div>
          {!isUnit && <div className="grid grid-cols-2 gap-4">
            <form.Field name="pourCl" validators={{ onSubmit: ({ value }) =>
              decimal(value, { label: "en shotstorlek i cl", places: 1, min: 0.1, max: maxPourMl / 10, required: true }),
            }}>
              {(field) => <FormInput field={field} label="Shot (cl)" descriptionId="pour-hint"
                control={{ inputMode: "decimal", "aria-required": true }}
                description={<FieldDescription id="pour-hint">Mängden i ett glas som säljs.</FieldDescription>} />}
            </form.Field>
            <form.Field name="amount" validators={{ onSubmit: ({ value }) => sellingPriceError(value) }}>
              {(field) => <SellingPriceInput field={field} label="Pris per shot (SEK)" />}
            </form.Field>
          </div>}
          {isUnit && <form.Field name="shelf" validators={{ onSubmit: ({ value }) => requiredText(value, "Välj ett hyllplan.") }}>
            {(field) => <FormField field={field} label="Hyllplan" descriptionId={hasAlcohol || shelf === "alcohol-free" ? "shelf-hint" : undefined}>
              {(control) => <>
                <NativeSelect {...control} className="w-full" value={field.state.value} aria-required onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value as typeof shelf)}>
                  <NativeSelectOption value="" disabled>Välj hyllplan</NativeSelectOption>
                  {shelves.map((item) => <NativeSelectOption key={item} value={item} disabled={item === "alcohol-free" && hasAlcohol}>
                    {shelfLabels[item]}
                  </NativeSelectOption>)}
                </NativeSelect>
                {(hasAlcohol || shelf === "alcohol-free") &&
                  <FieldDescription id="shelf-hint">Hyllplanet Alkoholfritt kräver 0 % alkohol.</FieldDescription>}
              </>}
            </FormField>}
          </form.Field>}
          <form.Field name="purchasePrice" validators={{ onSubmit: ({ value }) =>
            decimal(value, { label: "ett inköpspris", max: maxStockQuantity / 100 }),
          }}>
            {(field) => <FormInput field={field} label="Inköpspris (SEK)"
              control={{ inputMode: "decimal" }} />}
          </form.Field>
          {isUnit && <div className="grid grid-cols-2 gap-4">
            <form.Field name="minLevel" validators={{ onSubmit: ({ value }) => wholeNumber(value, 0, maxStockQuantity, false) }}>
              {(field) => <FormInput field={field} label="Miniminivå (valfri)" descriptionId="min-level-hint"
                control={{ inputMode: "numeric" }}
                description={<FieldDescription id="min-level-hint">Visas i Att köpa vid eller under nivån.</FieldDescription>} />}
            </form.Field>
            <form.Field name="parLevel" validators={{ onSubmit: ({ value, fieldApi }) =>
              wholeNumber(value, 1, maxStockQuantity, false) ??
              (value.trim() && Number(value) <= Number(fieldApi.form.getFieldValue("minLevel") || 0)
                ? "Påfyllningsnivån måste vara högre än miniminivån." : undefined)
            }}>
              {(field) => <FormInput field={field} label="Påfyllningsnivå (valfri)" descriptionId="par-level-hint"
                control={{ inputMode: "numeric" }}
                description={<FieldDescription id="par-level-hint">Föreslagen mängd att köpa är nivån minus saldot.</FieldDescription>} />}
            </form.Field>
          </div>}
          <form.Field name="imageUrl" validators={{ onSubmit: ({ value }) =>
            value === product?.imageUrl && imageSource === productImageSource(product.kind, product.alcoholByVolume)
              ? undefined : urlError(value, imageSource),
          }}>
            {(field) => <FormInput field={field} label="Bildlänk (valfri)" descriptionId="product-image-hint"
              control={{ type: "url", maxLength: maxProductImageUrlLength }}
              description={<FieldDescription id="product-image-hint">Klistra in en direkt bildlänk från {imageSource} eller Open Food Facts.</FieldDescription>} />}
          </form.Field>
          <form.Field name="productUrl" validators={{ onSubmit: ({ value }) => urlError(value) }}>
            {(field) => <FormInput field={field} label="Produktlänk (valfri)" control={{ type: "url", maxLength: maxProductUrlLength }} />}
          </form.Field>
          <form.Field name="tags">
            {(field) => <TagField tags={field.state.value} onChange={field.handleChange} disabled={save.isPending} />}
          </form.Field>
        </div>
        <Separator />
        <form.Field name="barcodes">
          {(barcodes) => <form.Field name="barcodeDraft" validators={{ onSubmit: ({ value }): string | undefined =>
            value.trim() ? barcodeProblem(value.trim(), barcodes.state.value) || undefined : undefined,
          }}>
            {(field) => <BarcodeField barcodes={barcodes.state.value} draft={field.state.value}
              error={field.state.meta.errors[0] ?? ""} onChange={barcodes.handleChange}
              onDraft={field.handleChange} onError={(error) => field.setErrorMap({ onSubmit: error || undefined })} />}
          </form.Field>}
        </form.Field>
        {!product && isUnit && <>
          <Separator />
          <form.Field name="amount" validators={{ onSubmit: ({ value }) => sellingPriceError(value) }}>
            {(field) => <SellingPriceInput field={field} />}
          </form.Field>
        </>}
        {save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
        <div className="dialog-actions">
          <Button type="button" variant="outline" onClick={onCancel}>Avbryt</Button>
          <Button type="submit">{product ? "Spara uppgifter" : "Skapa produkt"}</Button>
        </div>
      </fieldset>
    </Form>
  );
}
