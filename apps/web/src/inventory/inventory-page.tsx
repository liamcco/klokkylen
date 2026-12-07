import { getRouteApi } from "@tanstack/react-router";
import { InventoryHistorySection } from "../history/inventory-history-section";
import { InventoryValuationSection } from "../valuation/inventory-valuation-section";

const inventoryRoute = getRouteApi("/admin/inventory");

export function InventoryPage() {
  const { range } = inventoryRoute.useSearch();

  return (
    <>
      <header className="mb-6">
        <h1>Inventory</h1>
      </header>
      <div className="grid gap-7">
        <InventoryValuationSection />
        <InventoryHistorySection range={range} />
      </div>
    </>
  );
}
