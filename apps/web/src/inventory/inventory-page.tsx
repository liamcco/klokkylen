import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "~/shared/ui/button";
import { InventoryHistorySection } from "../history/inventory-history-section";
import { InventoryValuationSection } from "../valuation/inventory-valuation-section";

const inventoryRoute = getRouteApi("/admin/inventory");

export function InventoryPage() {
  const { range } = inventoryRoute.useSearch();
  const nav = buttonVariants({ variant: "link", className: "px-0" });

  return (
    <main className="page-shell max-w-[56rem]">
      <header className="mb-6">
        <nav aria-label="Navigation" className="mb-2 flex flex-wrap gap-x-4">
          <Link to="/" className={nav}><ArrowLeft data-icon="inline-start" /> Klokkylen</Link>
          <Link to="/admin/stock-records" className={nav}>Stock records</Link>
          <Link to="/admin/liquor" className={nav}>Liquor</Link>
        </nav>
        <h1>Inventory</h1>
      </header>
      <div className="grid gap-7">
        <InventoryValuationSection />
        <InventoryHistorySection range={range} />
      </div>
    </main>
  );
}
