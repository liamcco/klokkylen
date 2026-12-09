import { Combobox } from "@base-ui/react/combobox";
import { Link } from "@tanstack/react-router";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import type { Product } from "@klokkylen/contracts/catalogue";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";

function matchesProduct(product: Product, query: string) {
  const term = query.trim();
  return product.name.toLocaleLowerCase("sv-SE").includes(term.toLocaleLowerCase("sv-SE")) || product.barcodes.includes(term);
}

export function StockPurchaseProductPicker({ id, products, productId, disabled, onChange }: {
  id: string;
  products: Product[];
  productId: string;
  disabled: boolean;
  onChange: (product: Product | null) => void;
}) {
  const [query, setQuery] = useState("");
  const noMatches = !products.some((product) => matchesProduct(product, query));

  return (
    <Combobox.Root items={products} value={products.find((product) => product.id === productId) ?? null}
      itemToStringLabel={(product) => product.name} isItemEqualToValue={(a, b) => a.id === b.id}
      filter={matchesProduct}
      onInputValueChange={(value, { reason }) => { if (reason === "input-change") setQuery(value); }}
      onValueChange={(product) => {
        if (product) setQuery("");
        onChange(product);
      }} required disabled={disabled} autoHighlight>
      <div className="grid min-w-0 gap-2">
        <Label htmlFor={id}>Produkt</Label>
        <div className="relative">
          <Combobox.Input render={<Input id={id} className="h-11 pr-11" placeholder="Namn eller streckkod" />} />
          <Combobox.Trigger type="button" aria-label="Visa produkter"
            className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-3xl text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
            <ChevronDown aria-hidden="true" className="size-4" />
          </Combobox.Trigger>
        </div>
        {noMatches && !disabled && (
          <Link to="/admin/products" search={{ create: true }} target="_blank" rel="noopener"
            className="w-fit text-sm font-medium text-primary underline underline-offset-4">
            + Registrera ny<span className="sr-only"> produkt (öppnas i ny flik)</span>
          </Link>
        )}
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} className="z-50 w-(--anchor-width) max-w-(--available-width)">
          <Combobox.Popup className="overflow-hidden rounded-xl border bg-card shadow-lg data-empty:border-0 data-empty:shadow-none">
            <Combobox.Empty className="sr-only">Inga produkter matchar sökningen.</Combobox.Empty>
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
