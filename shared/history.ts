import { maxProductTagLength, productTagKey } from "./catalogue";
import type { InventoryFigures, InventoryView } from "./valuation";

export const historyRanges = ["24h", "7", "30", "90", "365", "all"] as const;
export type HistoryRange = typeof historyRanges[number];

export function readHistoryRange(value: unknown) {
  return historyRanges.find((range) => range === value);
}

export const historyRangeLabels: Record<HistoryRange, string> = {
  "24h": "24 h", "7": "7 dagar", "30": "30 dagar", "90": "90 dagar", "365": "365 dagar", all: "Hela perioden",
};

export const historyEventKinds = [
  "stock-purchase", "stock-count", "price", "bottle-arrival", "bottle-open", "bottle-empty",
  "stock-purchase-correction", "stock-count-correction", "price-correction", "report-superseded",
  "bottle-open-reversed", "bottle-empty-restored", "bottle-empty-corrected", "bottle-cost-corrected", "bottle-removed",
] as const;

export type HistoryEventKind = typeof historyEventKinds[number];

export const historyEventLabels: Record<HistoryEventKind, string> = {
  "stock-purchase": "Inköp",
  "stock-count": "Inventering",
  price: "Prisändring",
  "bottle-arrival": "Flaska registrerad i lager",
  "bottle-open": "Flaska öppnad",
  "bottle-empty": "Flaska tömd",
  "bottle-open-reversed": "Öppning ångrad",
  "bottle-empty-restored": "Tömning ångrad",
  "stock-purchase-correction": "Inköp korrigerat",
  "stock-count-correction": "Inventering korrigerad",
  "price-correction": "Prisändring korrigerad",
  "report-superseded": "Slutrapport ersatt",
  "bottle-empty-corrected": "Tömning korrigerad",
  "bottle-cost-corrected": "Flaskans inköpspris korrigerat",
  "bottle-removed": "Flaska borttagen",
};

export const liquorHistoryEventKinds = historyEventKinds.filter((kind) =>
  kind !== "stock-count" && kind !== "stock-count-correction" && kind !== "report-superseded");
export const historyEventSearchLimit = 100;

export function readHistoryEventKind(value: unknown) {
  return historyEventKinds.find((kind) => kind === value);
}

export function readHistoryProductId(value: unknown) {
  if (typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    return value.toLowerCase();
  }
}

export function readHistoryDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return;
  const day = new Date(value);
  if (!Number.isNaN(day.valueOf()) && day.toISOString().slice(0, 10) === value) return value;
}

export function readHistoryActor(value: unknown) {
  if (typeof value === "string" && value.startsWith("name:") && value.length > 5 && !value.includes("\0")) {
    return value;
  }
  return readHistoryProductId(value);
}

export function readHistoryTag(value: unknown) {
  if (typeof value !== "string" || /[\r\n\0]/.test(value) || value.trim().length > maxProductTagLength) return;
  return productTagKey(value) || undefined;
}

export type HistoryActorOption = { value: string; label: string };

export type HistoryEventFilters = {
  by?: string[];
  actions?: HistoryEventKind[];
  products?: string[];
  tags?: string[];
  productId?: string;
  kind?: HistoryEventKind;
  from?: string;
  through?: string;
  q?: string;
};

export type HistoryEvent =
  | { kind: "stock-purchase" | "stock-count" | "stock-purchase-correction"; id: string }
  | {
    kind: "report-superseded";
    id: string;
    productId: string;
    productName: string;
    report: {
      reportedAt: string;
      reportedBy: string | null;
      source: { kind: "count" | "stock-purchase"; id: string; withdrawn: boolean };
    };
  }
  | {
    kind: Exclude<HistoryEventKind, "stock-purchase" | "stock-count" | "stock-purchase-correction" | "report-superseded">;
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

export type DatedHistoryEvent = HistoryEvent & {
  at: string;
  actorName: string | null;
  auditKey?: string;
  recordedAt?: string;
  effectiveAt?: string;
};

export type HistoryEventPage = {
  events: DatedHistoryEvent[];
  position?: number;
  total?: number;
  older?: string;
  newer?: string;
};
