import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ChevronRight, Plus, Search } from "lucide-react";
import type { CatalogueChange, Product, ProductList } from "@klokkylen/contracts/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { AppDialog } from "~/shared/ui/dialog";
import { Input } from "~/shared/ui/input";
import { Button, buttonVariants } from "~/shared/ui/button";
import { catalogueRequest, jsonRequest, productsQuery, productTagsQuery } from "./api";
import { ProductArt } from "~/fridge/drink-art";
import { drinkMeasurements, formatPrice, shelfLabels } from "./format";
import { PriceHistory } from "./price-history";
import { ProductForm } from "./product-form";

const route = getRouteApi("/admin/products");

export function CataloguePage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Product | { id: string } | null>(null);
  const { create: creating } = route.useSearch();
  const navigate = route.useNavigate();
  const [editing, setEditing] = useState(false);
  const catalogue = useQuery(productsQuery);
  const term = search.trim();
  const results = useQuery({
    queryKey: ["products", term],
    queryFn: ({ signal }) => catalogueRequest<ProductList>("?q=" + encodeURIComponent(term), { signal }),
    enabled: Boolean(term),
  });
  const listing = term ? results : catalogue;
  const product = catalogue.data?.products.find((item) => item.id === selected?.id)
    ?? (selected && "name" in selected ? selected : undefined);

  async function refresh(id: string) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: productTagsQuery.queryKey }),
      queryClient.invalidateQueries({ queryKey: ["fridge"] }),
      queryClient.invalidateQueries({ queryKey: ["liquor"] }),
      queryClient.invalidateQueries({ queryKey: ["history"] }),
      queryClient.invalidateQueries({ queryKey: ["valuation"] }),
      queryClient.invalidateQueries({ queryKey: ["selling-prices", id] }),
      queryClient.invalidateQueries({ queryKey: ["catalogue-changes", id] }),
    ]);
  }

  function select(product: Product | { id: string } | null) {
    if (creating) void navigate({ search: {}, replace: true });
    setEditing(false);
    setSelected(product);
  }

  function showSavedProduct(id: string) {
    if (creating) setSearch("");
    select({ id });
  }

  return (
    <>
      <header className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>Produktkatalog</h1>
          <Link to="/admin/products" search={{ create: true }} aria-haspopup="dialog" disabled={!catalogue.data}
            className={buttonVariants()} onClick={() => select(null)}>
            <Plus data-icon="inline-start" />Ny produkt
          </Link>
        </div>
      </header>
      {catalogue.data && (
        <AppDialog open={creating || Boolean(product)} onClose={() => select(null)}
          title={creating ? "Ny produkt" : editing ? "Redigera produkt" : product?.name ?? "Produkt"}>
          {creating || editing ? (
            <ProductForm
              key={product?.id ?? "new"}
              product={creating ? undefined : product}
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
              <PriceHistory id={product.id} today={catalogue.data.today} kind={product.kind} onSave={() => refresh(product.id)} />
              <CatalogueChanges id={product.id} />
            </>
          )}
        </AppDialog>
      )}
      <section aria-label="Produkter">
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="bg-card pl-9"
            type="search"
            aria-label="Sök efter namn eller streckkod"
            placeholder="Sök efter namn eller streckkod"
            maxLength={160}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {listing.isPending && <p role="status" className="mt-4 text-sm text-muted-foreground">Läser in produkter…</p>}
        {listing.isError && (
          <Alert variant="destructive" className="mt-4">
            <AlertTitle>{listing.error.message}</AlertTitle>
            <Button variant="link" className="w-fit px-0" onClick={() => void listing.refetch()}>Försök igen</Button>
          </Alert>
        )}
        {listing.data?.products.length === 0 && (
          <p className="mt-4 text-sm text-muted-foreground">{term ? "Inga produkter matchar sökningen." : "Inga produkter har registrerats ännu."}</p>
        )}
        {!!listing.data?.products.length && (
          <div className="mt-4 grid gap-5">
            <ProductGroup name="Drycker" products={listing.data.products.filter(({ kind }) => kind === "unit")}
              select={select} />
            <ProductGroup name="Sprit" products={listing.data.products.filter(({ kind }) => kind === "liquor")}
              select={select} />
          </div>
        )}
      </section>
    </>
  );
}

function ProductGroup({ name, products, select }: {
  name: string;
  products: Product[];
  select: (product: Product) => void;
}) {
  if (!products.length) return null;

  return (
    <section>
      <h2 className="mb-2 text-base font-semibold">{name}</h2>
      <ul className="divide-y rounded-xl border bg-card">
        {products.map((item) => (
          <li key={item.id}>
            <Button
              type="button"
              variant="ghost"
              aria-haspopup="dialog"
              className="h-auto w-full justify-start gap-3 rounded-md px-3 py-2.5 text-left whitespace-normal"
              onClick={() => select(item)}
            >
              <span className="relative flex h-10 w-8 shrink-0 items-end justify-center rounded bg-muted/70 p-1 text-primary/75">
                <ProductArt container={item.container} imageUrl={item.imageUrl} className="size-full" warnOnError />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words font-semibold">{item.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {[item.shelf && shelfLabels[item.shelf], drinkMeasurements(item)].filter(Boolean).join(" / ")}
                </span>
              </span>
              <span className="shrink-0 text-right text-xs tabular-nums sm:text-sm">
                {item.kind === "unit" && <span className="block">{item.currentPriceMinor === null ? "Pris saknas" : formatPrice(item.currentPriceMinor)}</span>}
                {!item.active && <Badge variant="outline">Inaktiv</Badge>}
              </span>
              <ChevronRight aria-hidden="true" className="text-muted-foreground" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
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
      {product.description && <p className="mb-4 whitespace-pre-wrap wrap-anywhere text-sm">{product.description}</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Typ</dt>
          <dd>{product.kind === "unit" ? "Säljs per burk eller flaska" : "Sprit"}</dd>
        </div>
        {product.container && (
          <div>
            <dt className="text-muted-foreground">Förpackning</dt>
            <dd>{product.container === "can" ? "Burk" : "Flaska"}</dd>
          </div>
        )}
        {product.shelf && (
          <div>
            <dt className="text-muted-foreground">Hyllplan</dt>
            <dd>{shelfLabels[product.shelf]}</dd>
          </div>
        )}
        <div>
          <dt className="text-muted-foreground">Status</dt>
          <dd><Badge variant={product.active ? "secondary" : "outline"}>{product.active ? "Aktiv" : "Inaktiv"}</Badge></dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Volym</dt>
          <dd>{product.volumeMl == null ? "—" : `${product.volumeMl / 10} cL`}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Alkohol</dt>
          <dd>{product.alcoholByVolume == null ? "—" : `${product.alcoholByVolume}% ABV`}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Inköpspris per enhet exkl. pant</dt>
          <dd>{product.purchasePriceMinor == null ? "Pris saknas" : formatPrice(product.purchasePriceMinor)}</dd>
        </div>
        {product.expectedStock !== null && (
          <div>
            <dt className="text-muted-foreground">Förväntat lager</dt>
            <dd>{product.expectedStock}</dd>
          </div>
        )}
        {product.tags.length > 0 && (
          <div className="col-span-2">
            <dt className="text-muted-foreground">Taggar</dt>
            <dd>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {product.tags.map((tag) => (
                  <li key={tag} className="min-w-0 max-w-full">
                    <Badge variant="secondary" className="h-auto max-w-full whitespace-normal wrap-anywhere">{tag}</Badge>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        <div className="col-span-2">
          <dt className="text-muted-foreground">Streckkoder</dt>
          <dd>
            {product.barcodes.length ? (
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {product.barcodes.map((barcode) => (
                  <li key={barcode} className="min-w-0 max-w-full">
                    <Badge variant="outline" className="h-auto max-w-full break-all whitespace-normal tabular-nums">{barcode}</Badge>
                  </li>
                ))}
              </ul>
            ) : "Inga"}
          </dd>
        </div>
      </dl>
      {product.productUrl && <p className="mt-4 text-sm">
        <a href={product.productUrl} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">
          Visa produktsida
        </a>
      </p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onEdit}>Redigera uppgifter</Button>
        <Button size="sm" variant="outline" onClick={() => status.mutate()} disabled={status.isPending}>
          {product.active ? "Inaktivera" : "Återaktivera"}
        </Button>
      </div>
      {status.error && <Alert variant="destructive" className="mt-3"><AlertTitle>{status.error.message}</AlertTitle></Alert>}
    </>
  );
}

const changeLabels: Record<CatalogueChange["action"], string> = {
  register: "Registrerad",
  edit: "Redigerad",
  activate: "Återaktiverad",
  deactivate: "Inaktiverad",
  "purchase-price": "Inköpspris uppdaterat",
};
const changeTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });

function CatalogueChanges({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const changes = useQuery({
    queryKey: ["catalogue-changes", id],
    queryFn: ({ signal }) => catalogueRequest<CatalogueChange[]>(`/${id}/changes`, { signal }),
    enabled: open,
  });
  return <details className="mt-4 text-sm" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="w-fit cursor-pointer font-medium">Katalogändringar</summary>
    {changes.isPending && <p role="status" className="mt-2 text-muted-foreground">Läser in ändringar…</p>}
    {changes.isError && <Alert variant="destructive" className="mt-2">
      <AlertTitle>{changes.error.message}</AlertTitle>
      <Button variant="link" onClick={() => void changes.refetch()}>Försök igen</Button>
    </Alert>}
    {changes.data?.length === 0 && <p className="mt-2 text-muted-foreground">Inga registrerade katalogändringar.</p>}
    {changes.data && <ul className="mt-2 divide-y">
      {changes.data.map(({ id: changeId, action, recordedAt, recordedBy }) => <li key={changeId} className="py-2">
        {changeLabels[action]}{recordedBy && ` av ${recordedBy}`}
        <time className="ml-2 text-muted-foreground" dateTime={recordedAt}>{changeTime.format(new Date(recordedAt))}</time>
      </li>)}
    </ul>}
  </details>;
}
