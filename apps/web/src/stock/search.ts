import type { InventoryView } from "@klokkylen/contracts/valuation";

/** Lager shows the unit drinks (burkar och flaskor) or the liquor (sprit). */
export const readStockSearch = (search: Record<string, unknown>): { view: InventoryView } => ({
  view: search.view === "liquor" ? "liquor" : "drinks",
});
