import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Product, ProductDetails } from "@klokkylen/contracts/catalogue";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { liquorProductsQuery } from "~/liquor/api";
import { barcodeLookupQuery, fridgeQuery, productsQuery, productTagsQuery } from "./api";
import { ProductForm } from "./product-form";

/** Registers a product for a scanned barcode that isn't in the catalogue, prefilled from Open Food Facts when it knows it. */
export function RegisterScannedProduct({ barcode, kind, draft, onSave, onCancel }: {
  barcode: string;
  kind: ProductDetails["kind"];
  draft?: Partial<ProductDetails>;
  onSave: (product: Product) => void;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const [registeredId, setRegisteredId] = useState<string | null>(null);
  const catalogue = useQuery(productsQuery);
  const lookup = useQuery({ ...barcodeLookupQuery(barcode), enabled: /^\d{8,14}$/.test(barcode) });
  const resume = useMutation({
    mutationFn: async ({ id, retry = false }: { id: string; retry?: boolean }) => {
      const product = (await queryClient.fetchQuery({ ...productsQuery, staleTime: retry ? 0 : undefined })).products.find((item) => item.id === id);
      if (!product) throw new Error("Den sparade produkten finns inte i produktkatalogen än.");
      return product;
    },
    onSuccess: onSave,
  });
  const suggestion = lookup.data?.product;
  const loading = !catalogue.data || (lookup.isPending && lookup.fetchStatus !== "idle");

  return (
    <AppDialog open onClose={onCancel} title="Ny produkt" description={`Streckkod ${barcode}`}>
      {registeredId ? (
        resume.isError
          ? <Alert variant="destructive">
            <AlertTitle>Produkten sparades, men kunde inte läsas in.</AlertTitle>
            <Button type="button" variant="link" onClick={() => resume.mutate({ id: registeredId, retry: true })}>Försök igen</Button>
          </Alert>
          : <p role="status" className="pb-4 text-sm text-muted-foreground">Läser in den sparade produkten…</p>
      ) : loading ? <p role="status" className="pb-4 text-sm text-muted-foreground">Hämtar produktinfo från Open Food Facts…</p> : <>
        <p role="status" className="mb-4 text-sm text-muted-foreground">
          {suggestion ? "Uppgifterna kommer från Open Food Facts. Kontrollera dem innan du sparar."
            : lookup.isError ? "Open Food Facts svarar inte just nu. Fyll i uppgifterna själv."
            : "Open Food Facts känner inte till streckkoden. Fyll i uppgifterna själv."}
        </p>
        <ProductForm draft={{ ...draft, ...suggestion, name: suggestion?.name ?? draft?.name ?? "", kind, barcodes: [barcode] }}
          today={catalogue.data!.today}
          refresh={async () => {
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: productsQuery.queryKey }),
              queryClient.invalidateQueries({ queryKey: productTagsQuery.queryKey }),
              queryClient.invalidateQueries({ queryKey: fridgeQuery.queryKey }),
              queryClient.invalidateQueries({ queryKey: liquorProductsQuery.queryKey }),
            ]);
          }}
          onSave={(id) => {
            setRegisteredId(id);
            resume.mutate({ id });
          }}
          onCancel={onCancel} />
      </>}
    </AppDialog>
  );
}
