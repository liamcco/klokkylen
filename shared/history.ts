import type { InventoryFigures, InventoryView } from "./valuation";

export const historyRanges = ["24h", "7", "30", "90", "365", "all"] as const;
export type HistoryRange = typeof historyRanges[number];

export function readHistoryRange(value: unknown) {
  return historyRanges.find((range) => range === value);
}

export const historyRangeLabels: Record<HistoryRange, string> = {
  "24h": "24 h", "7": "7 dagar", "30": "30 dagar", "90": "90 dagar", "365": "365 dagar", all: "Allt",
};

export function readHistoryDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return;
  const day = new Date(value);
  if (!Number.isNaN(day.valueOf()) && day.toISOString().slice(0, 10) === value) return value;
}

export type HistoryTotals = {
  knownPurchaseValueMinor: number;
  sellingValueMinor: number;
  unknownCostUnits: number;
  unknownCostBottles: number;
  sellableUnits: number;
  presentLiquorBottles: number;
  inventory: Record<InventoryView, InventoryFigures>;
};

export type HistoryPoint = HistoryTotals & {
  at: string;
  hasEvent: boolean;
};

export type InventoryHistory = {
  from: string;
  through: string;
  points: HistoryPoint[];
  estimatedProfit: Record<InventoryView, EstimatedProfit>;
  /** The best sellers of the period, most sold first. */
  topSellers: Record<InventoryView, TopSeller[]>;
};

export type TopSeller = {
  productId: string;
  name: string;
  /** Unit drinks in units, liquor in millilitres. */
  quantity: number;
};

export type EstimatedProfit = {
  amountMinor: number | null;
  /** Unit drinks in units, liquor in millilitres. */
  unrecordedSales: number;
  unvalued: number;
};
