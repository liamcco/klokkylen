import { getRouteApi, Link } from "@tanstack/react-router";
import { inventoryViewLabels, inventoryViews } from "../../../../shared/valuation";
import { buttonVariants } from "~/shared/ui/button";
import { InventoryHistorySection } from "../history/inventory-history-section";
import { InventoryValuationSection } from "../valuation/inventory-valuation-section";

const inventoryRoute = getRouteApi("/admin/inventory");

export function InventoryPage() {
  const { range, view } = inventoryRoute.useSearch();

  return (
    <>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1>Inventory</h1>
        <nav aria-label="Inventory type" className="flex gap-1 rounded-full bg-muted p-1">
          {inventoryViews.map((option) => (
            <Link key={option} to="/admin/inventory" search={{ range, view: option }}
              aria-current={view === option ? "true" : undefined}
              className={buttonVariants({ size: "sm", variant: view === option ? "default" : "ghost" })}>
              {inventoryViewLabels[option]}
            </Link>
          ))}
        </nav>
      </header>
      <div className="grid gap-7">
        <InventoryValuationSection view={view} />
        <InventoryHistorySection key={view} range={range} view={view} />
      </div>
    </>
  );
}
