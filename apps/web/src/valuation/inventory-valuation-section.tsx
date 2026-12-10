import { useQuery } from "@tanstack/react-query";
import type { InventoryValuation, InventoryView } from "@klokkylen/contracts/valuation";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { formatPrice } from "~/catalogue/format";
import { valuationQuery } from "./api";

const count = new Intl.NumberFormat("sv-SE");

export function InventoryValuationSection({ view }: { view: InventoryView }) {
  const valuation = useQuery(valuationQuery);

  return (
    <section aria-labelledby="inventory-valuation">
      <h2 id="inventory-valuation" className="mb-3 text-xl font-semibold">Aktuellt lagervärde</h2>
      {valuation.isPending && <p role="status" className="text-sm text-muted-foreground">Beräknar lagervärde…</p>}
      {valuation.isError && <Alert variant="destructive">
        <AlertTitle>{valuation.error.message}</AlertTitle>
        <Button type="button" variant="link" className="w-fit px-0" onClick={() => void valuation.refetch()}>Försök igen</Button>
      </Alert>}
      {valuation.data && <ValuationTotals value={valuation.data} view={view} />}
    </section>
  );
}

function ValuationTotals({ value, view }: { value: InventoryValuation; view: InventoryView }) {
  const figures = value.inventory[view];
  const items = view === "drinks" ? "drycker" : "flaskor";
  const negativeBalances = value.negativeBalances.filter((item) => item.kind === (view === "drinks" ? "unit" : "liquor"));
  return (
    <div className="rounded-xl border bg-card p-4 sm:p-5">
      {negativeBalances.length > 0 && <div role="alert" className="mb-4 rounded-md bg-muted px-3 py-2 text-sm">
        <p>Negativt lagersaldo:</p>
        <ul>{negativeBalances.map((item) => <li key={item.productId}>{item.name}: {count.format(item.quantity)}{item.kind === "liquor" ? " ml" : ""}</li>)}</ul>
      </div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <section>
          <h3 className="font-semibold">Inköpsvärde</h3>
          <p className="text-2xl font-semibold tabular-nums">{formatPrice(figures.purchaseValueMinor)}</p>
          {figures.unknownCost > 0 && (
            <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">
              Inköpspris saknas ({items}) {count.format(figures.unknownCost)}
            </p>
          )}
        </section>
        <section>
          <h3 className="font-semibold">Försäljningsvärde</h3>
          <p className="text-2xl font-semibold tabular-nums">{formatPrice(figures.sellingValueMinor)}</p>
          {(figures.missingSellingPrice > 0 || figures.unknownMeasurements > 0) && (
            <p className="text-sm text-muted-foreground">Delsumma med känt värde</p>
          )}
          {figures.missingSellingPrice > 0 && <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">
            Försäljningspris saknas ({items}) {count.format(figures.missingSellingPrice)}
          </p>}
          {figures.unknownMeasurements > 0 && <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">
            Volym eller alkoholhalt saknas (flaskor) {count.format(figures.unknownMeasurements)}
          </p>}
        </section>
      </div>
    </div>
  );
}
