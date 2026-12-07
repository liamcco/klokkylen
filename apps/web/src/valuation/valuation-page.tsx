import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { InventoryValuation } from "../../../../shared/valuation";
import { apiRequest } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { formatPrice } from "../catalogue/format";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Oslo" });
const count = new Intl.NumberFormat();

export function ValuationPage() {
  const valuation = useQuery({
    queryKey: ["valuation"],
    queryFn: ({ signal }) => apiRequest<InventoryValuation>("/valuation", "Could not load inventory valuation.", { signal }),
  });

  return (
    <main className="page-shell max-w-[56rem]">
      <header className="mb-6">
        <nav aria-label="Navigation" className="mb-2 flex flex-wrap gap-x-4">
          <Link to="/" className={buttonVariants({ variant: "link", className: "px-0" })}>
            <ArrowLeft data-icon="inline-start" /> Klokkylen
          </Link>
          <Link to="/admin/stock-counts" className={buttonVariants({ variant: "link", className: "px-0" })}>Stock counts</Link>
          <Link to="/admin/liquor" className={buttonVariants({ variant: "link", className: "px-0" })}>Liquor</Link>
          <Link to="/admin/history" search={{ range: "30" }} className={buttonVariants({ variant: "link", className: "px-0" })}>History</Link>
        </nav>
        <h1>Current inventory value</h1>
      </header>
      {valuation.isPending && <p role="status" className="text-sm text-muted-foreground">Calculating valuation…</p>}
      {valuation.isError && <Alert variant="destructive">
        <AlertTitle>{valuation.error.message}</AlertTitle>
        <Button type="button" variant="link" className="w-fit px-0" onClick={() => void valuation.refetch()}>Retry</Button>
      </Alert>}
      {valuation.data && <ValuationTotals value={valuation.data} />}
    </main>
  );
}

function ValuationTotals({ value }: { value: InventoryValuation }) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="valuation-totals">
      <h2 id="valuation-totals" className="text-sm text-muted-foreground">
        As of <time dateTime={value.at}>{dateTime.format(new Date(value.at))}</time> (Oslo time)
      </h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <section>
          <h3 className="font-semibold">Purchase-cost value</h3>
          <p className="text-2xl font-semibold tabular-nums">{formatPrice(value.knownPurchaseValueMinor)}</p>
          <p className="text-sm text-muted-foreground">Known-cost subtotal</p>
          <dl className="mt-3 flex max-w-xs justify-between gap-3 text-sm">
            <dt>Liquor included</dt>
            <dd className="tabular-nums">{formatPrice(value.liquorPurchaseValueMinor)}</dd>
          </dl>
          {value.unknownCostUnits + value.unknownCostBottles > 0 && (
            <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">
              Unknown purchase cost for {count.format(value.unknownCostUnits)} drink units and{" "}
              {count.format(value.unknownCostBottles)} liquor bottles.
            </p>
          )}
        </section>
        <section>
          <h3 className="font-semibold">Selling value</h3>
          <p className="text-2xl font-semibold tabular-nums">{formatPrice(value.sellingValueMinor)}</p>
          <p className="text-sm text-muted-foreground">Drinks sold by the can or bottle</p>
        </section>
      </div>
    </section>
  );
}
