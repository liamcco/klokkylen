import { useQuery } from "@tanstack/react-query";
import type { InventoryValuation } from "../../../../shared/valuation";
import { apiRequest } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { formatPrice } from "../catalogue/format";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Oslo" });
const count = new Intl.NumberFormat();

export function InventoryValuationSection() {
  const valuation = useQuery({
    queryKey: ["valuation"],
    queryFn: ({ signal }) => apiRequest<InventoryValuation>("/valuation", "Could not load inventory valuation.", { signal }),
  });

  return (
    <section aria-labelledby="inventory-valuation">
      <h2 id="inventory-valuation" className="mb-3 text-xl font-semibold">Current inventory value</h2>
      {valuation.isPending && <p role="status" className="text-sm text-muted-foreground">Calculating valuation…</p>}
      {valuation.isError && <Alert variant="destructive">
        <AlertTitle>{valuation.error.message}</AlertTitle>
        <Button type="button" variant="link" className="w-fit px-0" onClick={() => void valuation.refetch()}>Retry</Button>
      </Alert>}
      {valuation.data && <ValuationTotals value={valuation.data} />}
    </section>
  );
}

function ValuationTotals({ value }: { value: InventoryValuation }) {
  return (
    <div className="rounded-xl border bg-card p-4 sm:p-5">
      <p className="text-sm text-muted-foreground">
        As of <time dateTime={value.at}>{dateTime.format(new Date(value.at))}</time> (Oslo time)
      </p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <section>
          <h3 className="font-semibold">Purchase-cost value</h3>
          <p className="text-2xl font-semibold tabular-nums">{formatPrice(value.drinkPurchaseValueMinor)}</p>
          <p className="text-sm text-muted-foreground">Known costs for drinks sold by the can or bottle</p>
          {value.unknownCostUnits > 0 && (
            <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">
              Unknown purchase cost for {count.format(value.unknownCostUnits)} drink units.
            </p>
          )}
        </section>
        <section>
          <h3 className="font-semibold">Selling value</h3>
          <p className="text-2xl font-semibold tabular-nums">{formatPrice(value.sellingValueMinor)}</p>
          <p className="text-sm text-muted-foreground">Drinks sold by the can or bottle</p>
        </section>
      </div>
    </div>
  );
}
