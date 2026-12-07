export const historyRanges = ["30", "90", "all"] as const;
export type HistoryRange = typeof historyRanges[number];

export type HistoryEvent =
  | { kind: "shipment" | "stock-count"; id: string }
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
};

export type HistoryPoint = HistoryTotals & {
  at: string;
  events: HistoryEvent[];
};

export type InventoryHistory = {
  from: string;
  through: string;
  points: HistoryPoint[];
};
