import { needsBackdatingReason } from "@klokkylen/contracts/ledger";
import { isRecordId, parseEventTime } from "@klokkylen/contracts/http-values";
import { maxStockQuantity, type BottleObservation, type FoundBottleObservation, type SaveStockCountBody, type StockCount } from "@klokkylen/contracts/stock-counts";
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
type FoundBottleDraft = FoundBottleObservation & { key: string };

export type StockCountDraft = {
  items: CountDraftItem[];
  bottles: BottleObservation[];
  foundBottles: FoundBottleDraft[];
  /** When the drinks were counted, as local date and time. Blank counts at the time the count is saved. */
  countedAt: string;
  /** Retains the precise timestamp when re-entering a voided count at the same time. */
  originalEffectiveAt?: string;
  note: string;
  backdatingReason: string;
};

type DeviceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const stockCountDraftKey = "klokkylen:stock-count-draft";

export function emptyStockCountDraft(): StockCountDraft {
  return { items: [], bottles: [], foundBottles: [], countedAt: "", note: "", backdatingReason: "" };
}

const itemFields = ["productId", "quantity", "note", "openingCost"] as const;
const draftFields = ["countedAt", "note", "backdatingReason"] as const;

function hasStrings<K extends string>(value: unknown, fields: readonly K[]): value is Record<K, string> {
  return typeof value === "object" && value !== null &&
    fields.every((field) => typeof (value as Record<string, unknown>)[field] === "string");
}

function isBottleDraft(value: unknown): value is BottleObservation {
  return hasStrings(value, ["bottleId"]) && isRecordId(value.bottleId) &&
    "remainingMl" in value && validVolume(value.remainingMl, 0);
}

function isFoundBottleDraft(value: unknown): value is FoundBottleDraft {
  return hasStrings(value, ["key", "productId"]) && isRecordId(value.productId) &&
    "remainingMl" in value && validVolume(value.remainingMl, 1);
}

function validVolume(value: unknown, minimum: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maxStockQuantity;
}

export function readStockCountDraft(storage: DeviceStorage | undefined): StockCountDraft | null {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(stockCountDraftKey) ?? "null");
    if (!hasStrings(stored, draftFields) || !("items" in stored) || !Array.isArray(stored.items)) return null;
    const items: unknown[] = stored.items;
    if (!items.every((item) => hasStrings(item, itemFields))) return null;
    const bottles: unknown = "bottles" in stored ? stored.bottles : [];
    const foundBottles: unknown = "foundBottles" in stored ? stored.foundBottles : [];
    if (!Array.isArray(bottles) || !bottles.every(isBottleDraft) ||
        !Array.isArray(foundBottles) || !foundBottles.every(isFoundBottleDraft)) return null;
    const originalEffectiveAt = "originalEffectiveAt" in stored ? parseEventTime(stored.originalEffectiveAt) : null;
    return {
      countedAt: stored.countedAt, note: stored.note, backdatingReason: stored.backdatingReason,
      ...(originalEffectiveAt && { originalEffectiveAt: originalEffectiveAt.toISOString() }),
      bottles, foundBottles,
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
export function countedAt(draft: Pick<StockCountDraft, "countedAt" | "originalEffectiveAt">) {
  const original = draft.originalEffectiveAt ? parseEventTime(draft.originalEffectiveAt) ?? undefined : undefined;
  return draft.countedAt.trim() ? readLocalDateTime(draft.countedAt, "inventeringstid", original) : undefined;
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
    ...(draft.bottles.length && { bottles: draft.bottles }),
    ...(draft.foundBottles.length && {
      foundBottles: draft.foundBottles.map(({ productId, remainingMl }) => ({ productId, remainingMl })),
    }),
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
    originalEffectiveAt: count.effectiveAt,
    note: count.note ?? "",
    backdatingReason: "",
    bottles: count.bottles.filter(({ found }) => !found).map(({ bottleId, remainingMl }) => ({ bottleId, remainingMl })),
    foundBottles: count.bottles.filter(({ found }) => found).map(({ bottleId, productId, remainingMl }) => ({
      key: bottleId, productId, remainingMl,
    })),
    items: count.items.map(({ productId, quantity, note, openingStock, unitCostMinor, unknownCost, fallbackCostMinor }) => ({
      productId, quantity: String(quantity), note: note ?? "",
      openingCost: fallbackCostMinor != null ? amountText(fallbackCostMinor) : openingStock && !unknownCost ? amountText(unitCostMinor) : "",
    })),
  };
}
