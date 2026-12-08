import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ScanBarcode } from "lucide-react";
import { useState } from "react";
import type { Product } from "../../../../shared/catalogue";
import type { LiquorProduct } from "../../../../shared/liquor";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Label } from "~/shared/ui/label";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { ProductScanner } from "../catalogue/product-scanner";
import { ProductArt } from "../fridge/drink-art";
import { liquorProductsQuery, useLiquorSave } from "./api";
import { EmptyForm, OpeningStockForm, readEmptyingTime } from "./forms";
import { formatBottleCount } from "./format";

function LiquorRow({ product, scanned }: { product: LiquorProduct; scanned: boolean }) {
  const { id, name, imageUrl, opened, unopened } = product;
  const [emptyingStart, setEmptyingStart] = useState<Date | null>(null);
  const close = () => setEmptyingStart(null);
  const save = useLiquorSave(`/${id}/actions`, close);
  return <li className="grid gap-3 p-4 data-[scanned]:bg-primary/5 sm:p-5" data-scanned={scanned ? "" : undefined}>
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-14 w-10 shrink-0 items-end justify-center rounded-md bg-muted/70 p-1.5 text-[#865432]">
          <ProductArt container="bottle" imageUrl={imageUrl} className="size-full" />
        </span>
        <div className="min-w-0">
          <h2 id={`liquor-${id}`} tabIndex={-1} className="text-lg font-semibold wrap-anywhere outline-none">{name}</h2>
          <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
            <strong className="font-medium text-foreground">{formatBottleCount(opened, "opened")}</strong>
            <span aria-hidden="true"> · </span><span className="sr-only">, </span>
            <strong className="font-medium text-foreground">{formatBottleCount(unopened, "unopened")}</strong>
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!unopened || !!emptyingStart || save.isPending}
          onClick={() => save.mutate(() => ({ action: "open" }))}>Öppna</Button>
        <Button size="sm" variant="outline" disabled={!!emptyingStart || save.isPending}
          onClick={() => { save.reset(); setEmptyingStart(new Date()); }}>Töm</Button>
      </div>
    </div>
    {emptyingStart && <EmptyForm initial={emptyingStart} save={save} onClose={close} onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      save.mutate(() => ({ action: "empty", emptiedAt: readEmptyingTime(data, emptyingStart) }));
    }} />}
    {!emptyingStart && save.error && <Alert variant="destructive"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
  </li>;
}

export function LiquorPage() {
  const liquor = useQuery(liquorProductsQuery);
  const present = liquor.data?.filter(({ opened, unopened }) => opened + unopened > 0);
  const needsOpeningStock = liquor.data?.filter(({ hasOpeningStock }) => !hasOpeningStock) ?? [];
  const [recordOpening, setRecordOpening] = useState(false);
  const [openingProduct, setOpeningProduct] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<{ id: string; notice?: string } | null>(null);
  const queryClient = useQueryClient();

  function showBottles(product: Product) {
    setScanning(false);
    // Read the cache: a product registered from the scan isn't in this render's data yet.
    const bottles = queryClient.getQueryData(liquorProductsQuery.queryKey)?.find(({ id }) => id === product.id);
    if (bottles && bottles.opened + bottles.unopened > 0) {
      setScanned({ id: product.id });
      requestAnimationFrame(() => document.getElementById(`liquor-${product.id}`)?.focus());
    } else if (bottles && !bottles.hasOpeningStock && !bottles.hasBottleHistory) {
      setScanned(null);
      setRecordOpening(true);
      setOpeningProduct(product.id);
      requestAnimationFrame(() => document.getElementById("opening-stock-heading")?.scrollIntoView());
    } else {
      setScanned({ id: product.id, notice: `Inga flaskor av ${product.name} i lager.` });
    }
  }

  function closeOpeningStock() {
    setRecordOpening(false);
    setOpeningProduct("");
  }

  return <>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1>Sprit</h1>
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/admin/history/events" search={{ range: "all", scope: "liquor" }} className="text-sm font-medium text-primary underline underline-offset-4">
          Händelselogg
        </Link>
        <Button variant="outline" aria-haspopup="dialog" disabled={!liquor.data} onClick={() => setScanning(true)}>
          <ScanBarcode aria-hidden="true" /> Skanningsläge
        </Button>
        {needsOpeningStock.length > 0 && !recordOpening && (
          <Button variant="outline" onClick={() => setRecordOpening(true)}>Registrera ingångslager</Button>
        )}
      </div>
    </header>
    {scanned?.notice && <p role="status" className="mb-4 text-sm text-muted-foreground">{scanned.notice}</p>}
    {liquor.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in sprit…</p>}
    {liquor.isError && <Alert variant="destructive">
      <AlertTitle>{liquor.error.message}</AlertTitle>
      <Button variant="link" onClick={() => void liquor.refetch()}>Försök igen</Button>
    </Alert>}
    {liquor.data?.length === 0 && <p className="text-sm text-muted-foreground">Registrera en spritprodukt i produktkatalogen för att börja hålla koll på flaskor.</p>}
    {!!liquor.data?.length && present?.length === 0 && <p className="text-sm text-muted-foreground">Inga spritflaskor i lager.</p>}
    {!!present?.length && <ul className="divide-y rounded-xl border bg-card">
      {present.map((product) => <LiquorRow key={product.id} product={product} scanned={scanned?.id === product.id} />)}
    </ul>}
    {recordOpening && <section aria-labelledby="opening-stock-heading" className="mt-4 grid gap-4 rounded-xl border bg-card p-4 sm:p-5">
      <h2 id="opening-stock-heading" className="text-lg font-semibold">Ingångslager</h2>
      <Label className="grid w-fit gap-2">Spritprodukt
        <NativeSelect value={openingProduct} onChange={(event) => setOpeningProduct(event.target.value)}>
          <NativeSelectOption value="">Välj en produkt</NativeSelectOption>
          {needsOpeningStock.map(({ id, name }) => <NativeSelectOption key={id} value={id}>{name}</NativeSelectOption>)}
        </NativeSelect>
      </Label>
      {openingProduct
        ? <OpeningStockForm key={openingProduct} id={openingProduct} onClose={closeOpeningStock} />
        : <Button className="w-fit" type="button" variant="outline" onClick={closeOpeningStock}>Avbryt</Button>}
    </section>}
    {scanning && <ProductScanner kind="liquor" accepts={(product) => product.kind === "liquor"}
      rejection={(product) => `${product.name} säljs per burk eller flaska och finns inte här.`}
      onDone={() => setScanning(false)} onScan={showBottles} />}
  </>;
}
