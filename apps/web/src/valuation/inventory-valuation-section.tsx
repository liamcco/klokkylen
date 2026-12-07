import { useQuery } from "@tanstack/react-query";
import type { InventoryValuation, InventoryView } from "../../../../shared/valuation";
import { apiRequest } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { formatPrice } from "../catalogue/format";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Oslo" });
const count = new Intl.NumberFormat("sv-SE");

export function InventoryValuationSection({ view }: { view: InventoryView }) {
  const valuation = useQuery({
    queryKey: ["valuation"],
    queryFn: ({ signal }) => apiRequest<InventoryValuation>("/valuation", "Det gick inte att läsa in lagervärdet.", { signal }),
  });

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
  const items = view === "cans" ? "drycker" : "flaskor";
  return (
    <div className="rounded-xl border bg-card p-4 sm:p-5">
      <p className="text-sm text-muted-foreground">
        Per <time dateTime={value.at}>{dateTime.format(new Date(value.at))}</time> (Oslo-tid)
      </p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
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
          {view === "liquor" && <p className="mt-1 text-sm text-muted-foreground">Uppskattat med 20 kr per motsvarande 4 cl-snaps.</p>}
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
