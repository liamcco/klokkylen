import { needsBackdatingReason } from "@klokkylen/contracts/ledger";
import type { SaveStockCountBody, StockCount } from "@klokkylen/contracts/stock-counts";
import { localDateTime, readLocalDateTime } from "~/shared/date-time";
import { amountText, minorAmount } from "~/stock-purchases/receipt-draft";

export type CountDraftItem = {
  productId: string;
  /** The counted quantity as typed. */
  quantity: string;
  note: string;
  /** Cost per unit of Opening stock as typed, for a drink without history. Blank uses Förvalt inköpspris. */
  openingCost: string;
};

/** The count form's values, kept on the counter's device until the count is saved or cleared. */
export type StockCountDraft = {
  items: CountDraftItem[];
  /** When the drinks were counted, as local date and time. Blank counts at the time the count is saved. */
  countedAt: string;
  note: string;
  backdatingReason: string;
};

type DeviceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const stockCountDraftKey = "klokkylen:stock-count-draft";

export function emptyStockCountDraft(): StockCountDraft {
  return { items: [], countedAt: "", note: "", backdatingReason: "" };
}

const itemFields = ["productId", "quantity", "note", "openingCost"] as const;
const draftFields = ["countedAt", "note", "backdatingReason"] as const;

function hasStrings<K extends string>(value: unknown, fields: readonly K[]): value is Record<K, string> {
  return typeof value === "object" && value !== null &&
    fields.every((field) => typeof (value as Record<string, unknown>)[field] === "string");
}

export function readStockCountDraft(storage: DeviceStorage | undefined): StockCountDraft | null {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(stockCountDraftKey) ?? "null");
    if (!hasStrings(stored, draftFields) || !("items" in stored) || !Array.isArray(stored.items)) return null;
    const items: unknown[] = stored.items;
    if (!items.every((item) => hasStrings(item, itemFields))) return null;
    return {
      ...Object.fromEntries(draftFields.map((field) => [field, stored[field]])) as Omit<StockCountDraft, "items">,
      items: items.map((item) => Object.fromEntries(itemFields.map((field) => [field, item[field]])) as CountDraftItem),
    };
  } catch {
    return null;
  }
}

export function keepStockCountDraft(storage: DeviceStorage | undefined, draft: StockCountDraft) {
  try {
    storage?.setItem(stockCountDraftKey, JSON.stringify(draft));
  } catch {
    // The form still works when the device refuses to store it; it is just not kept across a reload.
  }
}

export function discardStockCountDraft(storage: DeviceStorage | undefined) {
  try {
    storage?.removeItem(stockCountDraftKey);
  } catch {
    // Nothing was kept.
  }
}

/** When the draft says the drinks were counted, or undefined for the time the count is saved. Throws when invalid. */
export function countedAt(draft: Pick<StockCountDraft, "countedAt">) {
  return draft.countedAt.trim() ? readLocalDateTime(draft.countedAt, "inventeringstid") : undefined;
}

/**
 * The request that saves the draft. Quantities must already be valid whole numbers. Drinks in `openingStock` have no
 * history, so a typed cost per unit is sent as their Opening stock cost.
 */
export function stockCountBody(draft: StockCountDraft, partial: boolean, openingStock: ReadonlySet<string>): SaveStockCountBody {
  const effectiveAt = countedAt(draft);
  return {
    ...(effectiveAt && { effectiveAt: effectiveAt.toISOString() }),
    partial,
    note: draft.note.trim() || null,
    backdatingReason: effectiveAt && needsBackdatingReason(effectiveAt, new Date()) ? draft.backdatingReason.trim() || null : null,
    items: draft.items.map(({ productId, quantity, note, openingCost }) => {
      const cost = openingStock.has(productId) ? minorAmount(openingCost) : null;
      return {
        productId, quantity: Number(quantity), note: note.trim() || null,
        ...(cost !== null && Number.isFinite(cost) && { openingUnitCostMinor: cost }),
      };
    }),
  };
}

/** The form values that enter a voided count again: same drinks, quantities, notes, Opening stock costs and time. */
export function stockCountDraftFrom(count: StockCount): StockCountDraft {
  return {
    countedAt: localDateTime(new Date(count.effectiveAt)),
    note: count.note ?? "",
    backdatingReason: "",
    items: count.items.map(({ productId, quantity, note, openingStock, unitCostMinor, unknownCost }) => ({
      productId, quantity: String(quantity), note: note ?? "",
      openingCost: openingStock && !unknownCost ? amountText(unitCostMinor) : "",
    })),
  };
}
