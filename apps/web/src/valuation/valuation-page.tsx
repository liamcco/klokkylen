import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import type { InventoryValuation } from "../../../../shared/valuation";
import { apiRequest } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button, buttonVariants } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { formatPrice } from "../catalogue/format";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" });
const count = new Intl.NumberFormat();

export function ValuationPage() {
  const [at, setAt] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const valuation = useQuery({
    queryKey: ["valuation", at],
    queryFn: ({ signal }) => apiRequest<InventoryValuation>(
      at === null ? "/valuation" : `/valuation?${new URLSearchParams({ at })}`,
      "Could not load inventory valuation.",
      { signal },
    ),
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
          <Link to="/admin/history" className={buttonVariants({ variant: "link", className: "px-0" })}>History</Link>
        </nav>
        <h1>Inventory valuation</h1>
      </header>
      <form className="mb-5 flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        try {
          const time = new Date(`${new FormData(event.currentTarget).get("at")}Z`).toISOString();
          setInputError(null);
          if (time === at) void valuation.refetch();
          else setAt(time);
        } catch {
          setInputError("Enter a valid valuation time.");
        }
      }}>
        <div className="grid gap-2">
          <Label htmlFor="valuation-time">Historical date and time (UTC)</Label>
          <Input id="valuation-time" name="at" type="datetime-local"
            defaultValue={new Date().toISOString().slice(0, 19)} step={1} required />
        </div>
        <Button type="submit">Show valuation</Button>
        <Button type="button" variant="outline" onClick={() => {
          setInputError(null);
          if (at === null) void valuation.refetch();
          else setAt(null);
        }}>Show current</Button>
      </form>
      {inputError && <Alert className="mb-4" variant="destructive"><AlertTitle>{inputError}</AlertTitle></Alert>}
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
        As of <time dateTime={value.at}>{dateTime.format(new Date(value.at))} UTC</time>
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
          <h3 className="font-semibold">Selling-price value</h3>
          <p className="text-2xl font-semibold tabular-nums">{formatPrice(value.sellingValueMinor)}</p>
        </section>
      </div>
      <section className="mt-4 border-t pt-4">
        <h3 className="font-semibold">Recorded pant</h3>
        <dl className="mt-2 grid max-w-xs grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
          <dt>Paid</dt><dd className="text-right tabular-nums">{formatPrice(value.pantPaidMinor)}</dd>
          <dt>Credited</dt><dd className="text-right tabular-nums">{formatPrice(value.pantCreditedMinor)}</dd>
        </dl>
      </section>
    </section>
  );
}
