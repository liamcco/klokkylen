import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { Product, ProductList } from "../../../../shared/catalogue";
import { Button } from "~/shared/ui/button";
import { catalogueRequest, jsonRequest } from "./api";
import { formatPrice, shelfLabels } from "./format";
import { PriceHistory } from "./price-history";
import { ProductForm } from "./product-form";

export function CataloguePage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Product | { id: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const catalogue = useQuery({
    queryKey: ["products"],
    queryFn: ({ signal }) => catalogueRequest<ProductList>("", { signal }),
  });
  const term = search.trim();
  const results = useQuery({
    queryKey: ["products", term],
    queryFn: ({ signal }) => catalogueRequest<ProductList>("?q=" + encodeURIComponent(term), { signal }),
    enabled: Boolean(term),
  });
  const listing = term ? results : catalogue;
  const product = catalogue.data?.products.find((item) => item.id === selected?.id)
    ?? (selected && "name" in selected ? selected : undefined);

  useEffect(() => {
    if (creating || selected) heading.current?.focus();
  }, [creating, selected]);

  async function refresh(id: string) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: ["selling-prices", id] }),
    ]);
  }

  function select(product: Product | { id: string } | null) {
    setCreating(false);
    setEditing(false);
    setSelected(product);
  }

  function showSavedProduct(id: string) {
    if (creating) setSearch("");
    select({ id });
  }

  return (
    <main className="catalogue">
      <header className="mb-7">
        <Link to="/" className="font-semibold text-primary underline underline-offset-4">Klokkylen</Link>
        <h1 className="mt-3">Product catalogue</h1>
      </header>
      <div className="catalogue-columns">
        <section aria-label="Products">
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-48 flex-1">
              Search by name or barcode
              <input
                type="search"
                maxLength={160}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <Button type="button" className="h-10" disabled={!catalogue.data} onClick={() => {
              select(null);
              setCreating(true);
            }}>New product</Button>
          </div>
          {listing.isPending && <p role="status" className="mt-4">Loading products…</p>}
          {listing.isError && (
            <p role="alert" className="mt-4 text-destructive">{listing.error.message}{" "}
              <button className="underline" onClick={() => void listing.refetch()}>Retry</button>
            </p>
          )}
          {listing.data?.products.length === 0 && (
            <p className="mt-4 text-muted-foreground">{term ? "No products match your search." : "No products registered yet."}</p>
          )}
          <ul className="mt-4 divide-y divide-border/50 overflow-hidden rounded-md border-border/65 bg-card empty:hidden [&:not(:empty)]:border">
            {listing.data?.products.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={item.id === selected?.id}
                  className="product-row"
                  onClick={() => select(item)}
                >
                  <span className="min-w-0">
                    <span className="block break-words font-semibold">{item.name}</span>
                    <span className="block text-sm text-muted-foreground">{item.shelf ? shelfLabels[item.shelf] : "Liquor"}</span>
                  </span>
                  <span className="text-right text-sm">
                    <span className="block font-semibold tabular-nums">
                      {item.currentPriceMinor === null ? "No current price" : formatPrice(item.currentPriceMinor)}
                    </span>
                    {!item.active && <span className="text-muted-foreground">Inactive</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        {catalogue.data && (creating || product) && (
          <section className="catalogue-panel" aria-labelledby="product-heading">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
              <h2 id="product-heading" ref={heading} tabIndex={-1} className="min-w-0 break-words text-xl font-bold">
                {creating ? "New product" : product?.name}
              </h2>
              <Button size="sm" variant="ghost" onClick={() => select(null)}>Close</Button>
            </div>
            {creating || editing ? (
              <ProductForm
                key={product?.id ?? "new"}
                product={product}
                today={catalogue.data.today}
                refresh={refresh}
                onSave={showSavedProduct}
                onCancel={() => creating ? select(null) : setEditing(false)}
              />
            ) : product && (
              <>
                <ProductSummary
                  key={product.id}
                  product={product}
                  onEdit={() => setEditing(true)}
                  onSave={() => refresh(product.id)}
                />
                <PriceHistory key={product.id} id={product.id} today={catalogue.data.today} onSave={() => refresh(product.id)} />
              </>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

function ProductSummary({ product, onEdit, onSave }: {
  product: Product;
  onEdit: () => void;
  onSave: () => Promise<void>;
}) {
  const status = useMutation({
    mutationFn: () => catalogueRequest("/" + product.id + "/status", jsonRequest("PATCH", { active: !product.active })),
    onSuccess: onSave,
  });
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Kind</dt>
          <dd>{product.kind === "unit" ? "Sold by the can or bottle" : "Liquor"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Container</dt>
          <dd>{product.container === "can" ? "Can" : "Bottle"}</dd>
        </div>
        {product.shelf && (
          <div>
            <dt className="text-muted-foreground">Shelf</dt>
            <dd>{shelfLabels[product.shelf]}</dd>
          </div>
        )}
        <div>
          <dt className="text-muted-foreground">Status</dt>
          <dd>{product.active ? "Active" : "Inactive"}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-muted-foreground">Barcodes</dt>
          <dd className="break-words tabular-nums">{product.barcodes.length ? product.barcodes.join(", ") : "None"}</dd>
        </div>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onEdit}>Edit details</Button>
        <Button size="sm" variant="outline" onClick={() => status.mutate()} disabled={status.isPending}>
          {product.active ? "Deactivate" : "Reactivate"}
        </Button>
      </div>
      {status.error && <p role="alert" className="mt-2 text-destructive">{status.error.message}</p>}
    </>
  );
}
