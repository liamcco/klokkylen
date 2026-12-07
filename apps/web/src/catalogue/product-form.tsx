import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { containers, shelves } from "../../../../shared/catalogue";
import type { Product, ProductDetails } from "../../../../shared/catalogue";
import { Button } from "~/shared/ui/button";
import { catalogueRequest, jsonRequest } from "./api";
import { PriceFields } from "./price-fields";
import { readPriceFields, shelfLabels } from "./format";

export function ProductForm({ product, today, refresh, onSave, onCancel }: {
  product?: Product;
  today: string;
  refresh: (id: string) => Promise<void>;
  onSave: (id: string) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<ProductDetails["kind"]>(product?.kind ?? "unit");

  const save = useMutation({
    mutationFn: (data: FormData) => {
      const details: ProductDetails = {
        name: String(data.get("name")),
        kind,
        shelf: kind === "unit" ? data.get("shelf") as ProductDetails["shelf"] : null,
        container: data.get("container") as ProductDetails["container"],
        barcodes: String(data.get("barcodes")).split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
      };
      return product
        ? catalogueRequest<{ id: string }>("/" + product.id, jsonRequest("PUT", details))
        : catalogueRequest<{ id: string }>("", jsonRequest("POST", { ...details, initialPrice: readPriceFields(data) }));
    },
    onSuccess: ({ id }) => refresh(id),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(new FormData(event.currentTarget), { onSuccess: ({ id }) => onSave(id) });
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <label>
        Name
        <input name="name" required maxLength={160} defaultValue={product?.name} />
      </label>
      <div className="grid gap-4 min-[420px]:grid-cols-2">
        <label>
          Kind
          <select name="kind" value={kind} onChange={(event) => setKind(event.target.value as ProductDetails["kind"])}>
            <option value="unit">Sold by the can or bottle</option>
            <option value="liquor">Liquor</option>
          </select>
        </label>
        <label>
          Container
          <select name="container" defaultValue={product?.container ?? "can"}>
            {containers.map((container) => (
              <option key={container} value={container}>{container === "can" ? "Can" : "Bottle"}</option>
            ))}
          </select>
        </label>
      </div>
      {kind === "unit" && (
        <label>
          Shelf
          <select name="shelf" required defaultValue={product?.shelf ?? ""}>
            <option value="" disabled>Choose a shelf</option>
            {shelves.map((shelf) => <option key={shelf} value={shelf}>{shelfLabels[shelf]}</option>)}
          </select>
        </label>
      )}
      <label>
        Barcodes
        <textarea name="barcodes" rows={3} defaultValue={product?.barcodes.join("\n")} aria-describedby="barcode-help" />
        <small id="barcode-help" className="text-muted-foreground">Optional. Enter one barcode per line.</small>
      </label>
      {!product && <PriceFields today={today} />}
      {save.error && <p role="alert" className="text-destructive">{save.error.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>{product ? "Save details" : "Create product"}</Button>
        <Button type="button" variant="outline" disabled={save.isPending} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
