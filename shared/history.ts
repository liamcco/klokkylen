import type { InventoryFigures, InventoryView } from "./valuation";

export const historyRanges = ["7", "30", "90", "365", "all"] as const;
export type HistoryRange = typeof historyRanges[number];

export function readHistoryRange(value: unknown) {
  return historyRanges.find((range) => range === value);
}

export const historyRangeLabels: Record<HistoryRange, string> = {
  "7": "7 dagar", "30": "30 dagar", "90": "90 dagar", "365": "365 dagar", all: "Hela perioden",
};

export const historyEventKinds = [
  "stock-purchase", "stock-count", "price", "bottle-arrival", "bottle-open", "bottle-empty",
  "bottle-open-reversed", "bottle-empty-restored",
] as const;

export type HistoryEvent =
  | { kind: "stock-purchase" | "stock-count"; id: string }
  | {
    kind: "price" | "bottle-arrival" | "bottle-open" | "bottle-empty" | "bottle-open-reversed" | "bottle-empty-restored";
    id: string;
    productId: string;
    productName: string;
  };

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
};

export type EstimatedProfit = {
  amountMinor: number | null;
  unvalued: number;
};

export type DatedHistoryEvent = HistoryEvent & { at: string; actorName: string | null };

export type HistoryEventPage = {
  events: DatedHistoryEvent[];
  older?: string;
  newer?: string;
};
