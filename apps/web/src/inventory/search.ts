import { readHistoryRange, type HistoryRange } from "@klokkylen/contracts/history";
import type { InventoryView } from "@klokkylen/contracts/valuation";

export const readInventorySearch = (search: Record<string, unknown>): { range: HistoryRange; view: InventoryView } => ({
  range: readHistoryRange(String(search.range)) ?? "7",
  view: search.view === "liquor" ? "liquor" : "drinks",
});
