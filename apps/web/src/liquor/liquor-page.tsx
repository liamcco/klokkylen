import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight, ScanBarcode } from "lucide-react";
import { useState } from "react";
import type { LiquorProduct } from "../../../../shared/liquor";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { Label } from "~/shared/ui/label";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { ProductScanner } from "../catalogue/product-scanner";
import { RegisterScannedProduct } from "../catalogue/register-scanned-product";
import { ProductArt } from "../fridge/drink-art";
import { liquorProductsQuery, useLiquorSave } from "./api";
import { EmptyForm, LiquorStockForm, readEmptyingTime } from "./forms";
import { formatBottleCount } from "./format";

function BottleCounts({ opened, unopened }: Pick<LiquorProduct, "opened" | "unopened">) {
  return <span className="block text-sm text-muted-foreground tabular-nums">
    {formatBottleCount(opened, "opened")}
    <span aria-hidden="true"> · </span><span className="sr-only">, </span>
    {formatBottleCount(unopened, "unopened")}
  </span>;
}

function LiquorRow({ product, onSelect }: { product: LiquorProduct; onSelect: () => void }) {
  return <li>
    <button type="button" aria-haspopup="dialog" onClick={onSelect}
      className="flex w-full cursor-pointer items-center gap-3 p-4 text-left hover:bg-muted/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:p-5">
      <span className="flex h-14 w-10 shrink-0 items-end justify-center rounded-md bg-muted/70 p-1.5 text-[#865432]">
        <ProductArt container="bottle" imageUrl={product.imageUrl} className="size-full" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold wrap-anywhere">{product.name}</span>
        <BottleCounts opened={product.opened} unopened={product.unopened} />
      </span>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
    </button>
  </li>;
}

function LiquorDetail({ product, onClose }: { product: LiquorProduct; onClose: () => void }) {
  const { id, name, imageUrl, opened, unopened } = product;
  const [emptyingStart, setEmptyingStart] = useState<Date | null>(null);
  const closeEmptyForm = () => setEmptyingStart(null);
  const save = useLiquorSave(`/${id}/actions`, closeEmptyForm);
  const inStock = opened + unopened > 0;

  return <AppDialog open onClose={onClose} title={name}>
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-4 rounded-xl border bg-muted/35 p-4">
      <span className="flex h-24 items-end justify-center text-[#865432]">
        <ProductArt container="bottle" imageUrl={imageUrl} className="size-full" />
      </span>
      <div role="status">
        {inStock ? <BottleCounts opened={opened} unopened={unopened} />
          : <span className="text-sm font-medium">Inga flaskor i lager.</span>}
      </div>
    </div>
    {inStock && !emptyingStart && <div className="dialog-actions">
      <Button className="h-11" variant="outline" disabled={!unopened || save.isPending}
        onClick={() => save.mutate(() => ({ action: "open" }))}>Öppna</Button>
      <Button className="h-11" variant="outline" disabled={save.isPending}
        onClick={() => { save.reset(); setEmptyingStart(new Date()); }}>Töm</Button>
    </div>}
    {emptyingStart && <div className="mt-4">
      <EmptyForm initial={emptyingStart} save={save} onClose={closeEmptyForm} onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        save.mutate(() => ({ action: "empty", emptiedAt: readEmptyingTime(data, emptyingStart) }));
      }} />
    </div>}
    {!emptyingStart && save.error && <Alert variant="destructive" className="mt-3"><AlertTitle>{save.error.message}</AlertTitle></Alert>}
  </AppDialog>;
}

type ScannedLiquor = Pick<LiquorProduct, "id" | "name">;
type LiquorDialog =
  | { kind: "scan" }
  | { kind: "detail"; id: string }
  | { kind: "out-of-stock" | "count"; product: ScannedLiquor }
  | { kind: "unknown" | "register"; barcode: string };

export function LiquorPage() {
  const liquor = useQuery(liquorProductsQuery);
  const present = liquor.data?.filter(({ opened, unopened }) => opened + unopened > 0) ?? [];
  const needsOpeningStock = liquor.data?.filter(({ hasOpeningStock, hasBottleHistory }) => !hasOpeningStock && !hasBottleHistory) ?? [];
  const [recordOpening, setRecordOpening] = useState(false);
  const [openingProduct, setOpeningProduct] = useState("");
  const [dialog, setDialog] = useState<LiquorDialog | null>(null);
  const detail = dialog?.kind === "detail" ? liquor.data?.find(({ id }) => id === dialog.id) : undefined;
  const closeDialog = () => setDialog(null);

  function showBottles(product: ScannedLiquor) {
    const inStock = present.some(({ id }) => id === product.id);
    setDialog(inStock ? { kind: "detail", id: product.id } : { kind: "out-of-stock", product });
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
        <Button variant="outline" aria-haspopup="dialog" disabled={!liquor.data} onClick={() => setDialog({ kind: "scan" })}>
          <ScanBarcode aria-hidden="true" /> Skanningsläge
        </Button>
        {needsOpeningStock.length > 0 && !recordOpening && (
          <Button variant="outline" onClick={() => setRecordOpening(true)}>Registrera ingångslager</Button>
        )}
      </div>
    </header>
    {liquor.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in sprit…</p>}
    {liquor.isError && <Alert variant="destructive">
      <AlertTitle>{liquor.error.message}</AlertTitle>
      <Button variant="link" onClick={() => void liquor.refetch()}>Försök igen</Button>
    </Alert>}
    {liquor.data && !present.length && <p className="text-sm text-muted-foreground">Inga spritflaskor i lager.</p>}
    {present.length > 0 && <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {present.map((product) => <LiquorRow key={product.id} product={product} onSelect={() => showBottles(product)} />)}
    </ul>}
    {recordOpening && <section aria-labelledby="opening-stock-heading" className="mt-4 grid gap-4 rounded-xl border bg-card p-4 sm:p-5">
      <h2 id="opening-stock-heading" className="text-lg font-semibold">Ingångslager</h2>
      <Label className="grid w-fit gap-2">Spritprodukt
        <NativeSelect value={openingProduct} onChange={(event) => setOpeningProduct(event.target.value)}>
          <NativeSelectOption value="">Välj en produkt</NativeSelectOption>
          {needsOpeningStock.map(({ id, name }) => <NativeSelectOption key={id} value={id}>{name}</NativeSelectOption>)}
        </NativeSelect>
      </Label>
      {needsOpeningStock.some(({ id }) => id === openingProduct)
        ? <LiquorStockForm key={openingProduct} id={openingProduct} opening onClose={closeOpeningStock} onSave={closeOpeningStock} />
        : <Button className="w-fit" type="button" variant="outline" onClick={closeOpeningStock}>Avbryt</Button>}
    </section>}
    {dialog?.kind === "scan" && <ProductScanner accepts={(product) => product.kind === "liquor"}
      rejection={(product) => `${product.name} säljs per burk eller flaska och finns inte här.`}
      onDone={closeDialog} onScan={showBottles} onUnknown={(barcode) => setDialog({ kind: "unknown", barcode })} />}
    {detail && <LiquorDetail key={detail.id} product={detail} onClose={closeDialog} />}
    {dialog?.kind === "out-of-stock" && <AppDialog open onClose={closeDialog} title={dialog.product.name}
      description="Inga flaskor i lager. Vill du inventera?">
      <div className="dialog-actions">
        <Button type="button" variant="outline" onClick={closeDialog}>Avbryt</Button>
        <Button type="button" onClick={() => setDialog({ kind: "count", product: dialog.product })}>Inventera</Button>
      </div>
    </AppDialog>}
    {dialog?.kind === "count" && <AppDialog open onClose={closeDialog} title={`Inventera ${dialog.product.name}`}>
      <LiquorStockForm id={dialog.product.id} onClose={closeDialog}
        onSave={() => setDialog({ kind: "detail", id: dialog.product.id })} />
    </AppDialog>}
    {dialog?.kind === "unknown" && <AppDialog open onClose={closeDialog} title="Okänd streckkod"
      description="Vill du registrera en ny spritprodukt?">
      <div className="dialog-actions">
        <Button type="button" variant="outline" onClick={closeDialog}>Avbryt</Button>
        <Button type="button" onClick={() => setDialog({ kind: "register", barcode: dialog.barcode })}>Registrera produkt</Button>
      </div>
    </AppDialog>}
    {dialog?.kind === "register" && <RegisterScannedProduct barcode={dialog.barcode} kind="liquor"
      onCancel={closeDialog} onSave={(product) => {
        if (product.kind === "liquor") showBottles(product);
        else closeDialog();
      }} />}
  </>;
}
