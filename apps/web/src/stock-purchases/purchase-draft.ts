import { parseEventTime } from "@klokkylen/contracts/http-values";
import { defaultCanPantMinor, stockPurchaseUnits, type StockPurchase } from "@klokkylen/contracts/stock-purchases";
import { localDateTime } from "~/shared/date-time";
import { amountText, draftLine, type LineDraft } from "./receipt-draft";

/** The Inköp form's values, kept on the device until the Inköp is saved or the form is cleared. */
export type StockPurchaseDraft = {
  lines: LineDraft[];
  arrival: string;
  originalEffectiveAt?: string;
  /** The supplier's name as typed; an existing supplier is picked by name when the Inköp is saved. */
  supplier: string;
  receiptTotal: string;
  receiptPant: string;
  returnedPant: string;
  receiptNote: string;
  backdatingReason: string;
};

type DeviceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const stockPurchaseDraftKey = "klokkylen:stock-purchase-draft";

/** The browser's local storage, or nothing when the browser refuses it. */
export function localDeviceStorage(): DeviceStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

const lineFields = ["key", "productId", "quantity", "unitsPerPack", "unitPrice", "exactNet", "pantPerCan", "note"] as const;
const draftFields = ["arrival", "supplier", "receiptTotal", "receiptPant", "returnedPant", "receiptNote", "backdatingReason"] as const;

function hasStrings<K extends string>(value: unknown, fields: readonly K[]): value is Record<K, string> {
  return typeof value === "object" && value !== null &&
    fields.every((field) => typeof (value as Record<string, unknown>)[field] === "string");
}

export function readStockPurchaseDraft(storage: DeviceStorage | undefined): StockPurchaseDraft | null {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(stockPurchaseDraftKey) ?? "null");
    if (!hasStrings(stored, draftFields) || !("lines" in stored) || !Array.isArray(stored.lines)) return null;
    const lines: unknown[] = stored.lines;
    if (!lines.every((line) => hasStrings(line, lineFields))) return null;
    const original = "originalEffectiveAt" in stored ? parseEventTime(stored.originalEffectiveAt) : null;
    return {
      ...(original && { originalEffectiveAt: original.toISOString() }),
      ...Object.fromEntries(draftFields.map((field) => [field, stored[field]])) as Omit<StockPurchaseDraft, "lines">,
      lines: lines.map((line) => Object.fromEntries(lineFields.map((field) => [field, line[field]])) as LineDraft),
    };
  } catch {
    return null;
  }
}

export function keepStockPurchaseDraft(storage: DeviceStorage | undefined, draft: StockPurchaseDraft) {
  try {
    storage?.setItem(stockPurchaseDraftKey, JSON.stringify(draft));
  } catch {
    // The form still works when the device refuses to store it; it is just not kept across a reload.
  }
}

export function discardStockPurchaseDraft(storage: DeviceStorage | undefined) {
  try {
    storage?.removeItem(stockPurchaseDraftKey);
  } catch {
    // Nothing was kept.
  }
}

/** The form values that enter a voided Inköp again: same lines, amounts, pant, receipt and effective time. */
export function stockPurchaseDraftFrom(purchase: StockPurchase): StockPurchaseDraft {
  const defaultPant = purchase.pantMinor === null ? defaultCanPantMinor : 0;
  return {
    lines: purchase.lines.map((line) => {
      const units = stockPurchaseUnits(line);
      const wholeUnitPrice = line.netAmountMinor % units === 0;
      const pantPerCan = line.pantMinor === null ? defaultPant : line.pantMinor / units;
      return {
        ...draftLine(),
        productId: line.productId,
        quantity: String(line.quantity),
        unitsPerPack: line.unitsPerPack === null ? "" : String(line.unitsPerPack),
        unitPrice: wholeUnitPrice ? amountText(line.netAmountMinor / units) : "",
        exactNet: wholeUnitPrice ? "" : amountText(line.netAmountMinor),
        pantPerCan: pantPerCan === defaultPant ? "" : amountText(pantPerCan),
        note: line.note ?? "",
      };
    }),
    arrival: localDateTime(new Date(purchase.effectiveAt)),
    originalEffectiveAt: purchase.effectiveAt,
    supplier: purchase.supplier?.name ?? "",
    receiptTotal: amountText(purchase.receiptTotalMinor),
    receiptPant: amountText(purchase.pantMinor),
    returnedPant: purchase.returnedPantMinor ? amountText(purchase.returnedPantMinor) : "",
    receiptNote: purchase.note ?? "",
    backdatingReason: "",
  };
}
