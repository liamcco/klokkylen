import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { containers, maxProductDescriptionLength, maxProductImageUrlLength, maxProductUrlLength, productImageSource, shelves } from "@klokkylen/contracts/catalogue";
import type { Product, ProductDetails } from "@klokkylen/contracts/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "~/shared/ui/field";
import { Input } from "~/shared/ui/input";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { Textarea } from "~/shared/ui/textarea";
import { Separator } from "~/shared/ui/separator";
import { catalogueRequest, jsonRequest } from "./api";
import { BarcodeField, barcodeProblem } from "./barcode-field";
import { readOptionalDecimal, readPriceFields, shelfLabels } from "./format";
import { PriceFields } from "./price-fields";
import { TagField } from "./tag-field";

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
  const [kind, setKind] = useState<ProductDetails["kind"]>(initial?.kind ?? "unit");
  const [shelf, setShelf] = useState<ProductDetails["shelf"]>(initial?.shelf ?? null);
  const [abv, setAbv] = useState(initial?.alcoholByVolume?.toString() ?? "");
  const [barcodes, setBarcodes] = useState(initial?.barcodes ?? []);
  const [tags, setTags] = useState(initial?.tags ?? []);
  const [barcodeDraft, setBarcodeDraft] = useState("");
  const [barcodeError, setBarcodeError] = useState("");
  const isUnit = kind === "unit";
  const hasAlcohol = Number(abv.trim().replace(",", ".")) > 0;

  const save = useMutation({
    mutationFn: ({ data, barcodes }: { data: FormData; barcodes: string[] }) => {
      const volumeCl = readOptionalDecimal(String(data.get("volume")), "drink volume", 1);
      const defaultPurchasePrice = readOptionalDecimal(String(data.get("purchasePrice")), "ett inköpspris", 2);
      const defaultPurchasePriceMinor = defaultPurchasePrice === null ? null : Math.round(defaultPurchasePrice * 100);
      const details: Omit<ProductDetails, "purchasePriceMinor"> & { purchasePriceMinor?: number | null } = {
        name: String(data.get("name")),
        description: String(data.get("description")).trim() || null,
        kind,
        shelf: isUnit ? shelf : null,
        container: isUnit ? data.get("container") as ProductDetails["container"] : null,
        volumeMl: volumeCl === null ? null : Math.round(volumeCl * 10),
        alcoholByVolume: readOptionalDecimal(abv, "ABV", 2),
        imageUrl: String(data.get("imageUrl")).trim() || null,
        productUrl: String(data.get("productUrl")).trim() || null,
        barcodes,
        tags,
        purchasePriceMinor: defaultPurchasePriceMinor === product?.purchasePriceMinor ? undefined : defaultPurchasePriceMinor,
      };
      return product
        ? catalogueRequest<{ id: string }>("/" + product.id, jsonRequest("PUT", details))
        : catalogueRequest<{ id: string }>("", jsonRequest("POST", { ...details, initialPrice: isUnit ? readPriceFields(data) : undefined }));
    },
    onSuccess: ({ id }) => refresh(id),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const barcode = barcodeDraft.trim();
    const problem = barcode ? barcodeProblem(barcode, barcodes) : "";
    setBarcodeError(problem);
    if (problem) {
      event.currentTarget.querySelector<HTMLInputElement>("#barcode")?.focus();
      return;
    }
    save.mutate({
      data: new FormData(event.currentTarget),
      barcodes: barcode ? [...barcodes, barcode] : barcodes,
    }, { onSuccess: ({ id }) => onSave(id) });
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-5">
        <div className="grid gap-4">
          <Field>
            <FieldLabel htmlFor="product-name">Namn</FieldLabel>
            <Input id="product-name" name="name" required maxLength={160} defaultValue={initial?.name} />
          </Field>
          <Field>
            <FieldLabel htmlFor="product-description">Beskrivning (valfri)</FieldLabel>
            <Textarea id="product-description" name="description" rows={2} maxLength={maxProductDescriptionLength}
              defaultValue={initial?.description ?? ""} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="kind">Typ</FieldLabel>
              <NativeSelect id="kind" className="w-full" value={kind} onChange={(event) => setKind(event.target.value as ProductDetails["kind"])}>
                <NativeSelectOption value="unit">Säljs per burk eller flaska</NativeSelectOption>
                <NativeSelectOption value="liquor">Sprit</NativeSelectOption>
              </NativeSelect>
            </Field>
            {isUnit && (
              <Field>
                <FieldLabel htmlFor="container">Förpackning</FieldLabel>
                <NativeSelect id="container" name="container" className="w-full" defaultValue={initial?.container ?? "can"}>
                  {containers.map((item) => (
                    <NativeSelectOption key={item} value={item}>{item === "can" ? "Burk" : "Flaska"}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field>
              <FieldLabel htmlFor="volume">Volym (cl)</FieldLabel>
              <Input id="volume" name="volume" inputMode="decimal" placeholder="33"
                defaultValue={initial?.volumeMl == null ? "" : initial.volumeMl / 10} />
            </Field>
            <Field>
              <FieldLabel htmlFor="abv">Alkoholhalt (%)</FieldLabel>
              <Input id="abv" inputMode="decimal" placeholder="4.5" value={abv}
                required={isUnit && shelf === "alcohol-free"}
                aria-describedby={isUnit && shelf === "alcohol-free" ? "shelf-hint" : undefined}
                onChange={(event) => {
                  const value = event.target.value;
                  setAbv(value);
                  if (shelf === "alcohol-free" && Number(value.trim().replace(",", ".")) > 0) {
                    setShelf(null);
                  }
                }}
              />
            </Field>
          </div>
          {isUnit && (
            <Field>
              <FieldLabel htmlFor="shelf">Hyllplan</FieldLabel>
              <NativeSelect
                id="shelf"
                className="w-full"
                required
                value={shelf ?? ""}
                aria-describedby={hasAlcohol || shelf === "alcohol-free" ? "shelf-hint" : undefined}
                onChange={(event) => setShelf(event.target.value as ProductDetails["shelf"])}
              >
                <NativeSelectOption value="" disabled>Välj hyllplan</NativeSelectOption>
                {shelves.map((item) => (
                  <NativeSelectOption key={item} value={item} disabled={item === "alcohol-free" && hasAlcohol}>
                    {shelfLabels[item]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {(hasAlcohol || shelf === "alcohol-free") && (
                <FieldDescription id="shelf-hint">Hyllplanet Alkoholfritt kräver 0 % alkohol.</FieldDescription>
              )}
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="purchase-price">Förvalt inköpspris per burk eller flaska exkl. pant (valfritt, SEK)</FieldLabel>
            <Input id="purchase-price" name="purchasePrice" inputMode="decimal"
              defaultValue={initial?.purchasePriceMinor == null ? "" : (initial.purchasePriceMinor / 100).toFixed(2)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="product-image-url">Bildlänk (valfri)</FieldLabel>
            <Input id="product-image-url" name="imageUrl" type="url" maxLength={maxProductImageUrlLength}
              defaultValue={initial?.imageUrl ?? ""} aria-describedby="product-image-hint" />
            <FieldDescription id="product-image-hint">Klistra in en direkt bildlänk från {productImageSource(kind, hasAlcohol ? 1 : null)} eller Open Food Facts.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="product-url">Produktlänk (valfri)</FieldLabel>
            <Input id="product-url" name="productUrl" type="url" maxLength={maxProductUrlLength}
              defaultValue={initial?.productUrl ?? ""} />
          </Field>
          <TagField tags={tags} onChange={setTags} disabled={save.isPending} />
        </div>
        <Separator />
        <BarcodeField
          barcodes={barcodes}
          draft={barcodeDraft}
          error={barcodeError}
          onChange={setBarcodes}
          onDraft={setBarcodeDraft}
          onError={setBarcodeError}
        />
        {!product && isUnit && (
          <>
            <Separator />
            <FieldSet>
              <FieldLegend>Första försäljningspriset</FieldLegend>
              <PriceFields today={today} />
            </FieldSet>
          </>
        )}
        {save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
        <div className="dialog-actions">
          <Button type="button" variant="outline" onClick={onCancel}>Avbryt</Button>
          <Button type="submit">{product ? "Spara uppgifter" : "Skapa produkt"}</Button>
        </div>
      </fieldset>
    </form>
  );
}
