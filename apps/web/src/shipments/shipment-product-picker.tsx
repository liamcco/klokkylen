import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown } from "lucide-react";
import type { Product } from "../../../../shared/catalogue";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";

export function ShipmentProductPicker({ id, products, productId, disabled, onChange }: {
  id: string;
  products: Product[];
  productId: string;
  disabled: boolean;
  onChange: (product: Product | null) => void;
}) {
  return (
    <Combobox.Root items={products} value={products.find((product) => product.id === productId) ?? null}
      itemToStringLabel={(product) => product.name} isItemEqualToValue={(a, b) => a.id === b.id}
      filter={(product, query) => product.name.toLocaleLowerCase("sv-SE").includes(query.trim().toLocaleLowerCase("sv-SE"))
        || product.barcodes.includes(query.trim())}
      onValueChange={onChange} required disabled={disabled} autoHighlight>
      <div className="grid min-w-0 gap-2">
        <Label htmlFor={id}>Produkt</Label>
        <div className="relative">
          <Combobox.Input render={<Input id={id} className="h-11 pr-11" placeholder="Namn eller streckkod" />} />
          <Combobox.Trigger type="button" aria-label="Visa produkter"
            className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-3xl text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
            <ChevronDown aria-hidden="true" className="size-4" />
          </Combobox.Trigger>
        </div>
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} className="z-50 w-(--anchor-width) max-w-(--available-width)">
          <Combobox.Popup className="overflow-hidden rounded-xl border bg-card shadow-lg">
            <Combobox.Empty className="px-3 py-2 text-sm text-muted-foreground empty:hidden">Inga produkter matchar sökningen.</Combobox.Empty>
            <Combobox.List className="max-h-[min(16rem,var(--available-height))] overflow-y-auto overscroll-contain p-1 empty:hidden">
              {(product: Product) => (
                <Combobox.Item key={product.id} value={product}
                  className="flex min-h-10 cursor-default items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm wrap-anywhere data-highlighted:bg-muted">
                  <span>{product.name}{!product.active && <span className="text-muted-foreground"> (inaktiv)</span>}</span>
                  <Combobox.ItemIndicator><Check aria-hidden="true" className="size-4" /></Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
