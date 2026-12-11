import { expect, test } from "bun:test";
import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";
import { localDateTime } from "~/shared/date-time";
import {
  discardStockPurchaseDraft, keepStockPurchaseDraft, readStockPurchaseDraft, stockPurchaseDraftFrom, stockPurchaseDraftKey,
} from "./purchase-draft";
import { draftLine, receiptAmounts } from "./receipt-draft";

function deviceStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); },
  };
}

const unfinished = {
  lines: [{ ...draftLine(), productId: "cider", quantity: "2", unitPrice: "11,84", note: "Half price" }],
  arrival: "2026-12-01T18:30:00", supplier: "Coop", receiptTotal: "23,68", receiptPant: "", returnedPant: "4,00", receiptNote: "Coop",
  backdatingReason: "",
};

test("an unfinished Inköp form survives a reload on the same device until it is saved or discarded", () => {
  const storage = deviceStorage();
  expect(readStockPurchaseDraft(storage)).toBeNull();
  keepStockPurchaseDraft(storage, unfinished);
  expect(readStockPurchaseDraft(storage)).toEqual(unfinished);
  discardStockPurchaseDraft(storage);
  expect(readStockPurchaseDraft(storage)).toBeNull();
});

test("a damaged or unavailable device store gives an empty form instead of failing", () => {
  const storage = deviceStorage();
  for (const stored of ["{", "null", JSON.stringify({ ...unfinished, lines: [{ productId: 4 }] }), JSON.stringify({ lines: [] })]) {
    storage.items.set(stockPurchaseDraftKey, stored);
    expect(readStockPurchaseDraft(storage)).toBeNull();
  }
  const broken = {
    getItem: () => { throw new Error("SecurityError"); },
    setItem: () => { throw new Error("QuotaExceededError"); },
    removeItem: () => { throw new Error("SecurityError"); },
  };
  expect(readStockPurchaseDraft(broken)).toBeNull();
  expect(() => keepStockPurchaseDraft(broken, unfinished)).not.toThrow();
  expect(() => discardStockPurchaseDraft(broken)).not.toThrow();
  expect(readStockPurchaseDraft(undefined)).toBeNull();
});

test("Makulera och gör om prefills a form that saves the same receipt again", () => {
  const time = "2026-11-20T17:45:01.234Z";
  const voided: StockPurchase = {
    id: crypto.randomUUID(), status: "void", effectiveAt: time, recordedAt: time, accountId: null, savedBy: "Admin",
    supplier: { id: crypto.randomUUID(), name: "Systembolaget" },
    backdatingReason: null, voidedAt: time, voidedBy: "Admin", voidReason: "Wrong price",
    receiptTotalMinor: -150, pantMinor: null, returnedPantMinor: 500, note: "Includes snacks",
    lines: [
      { id: crypto.randomUUID(), productId: "pack", quantity: 2, unitsPerPack: 6, netAmountMinor: 12000, pantMinor: 2400, note: "Discount" },
      { id: crypto.randomUUID(), productId: "cans", quantity: 3, unitsPerPack: null, netAmountMinor: 3600, pantMinor: 300, note: null },
      { id: crypto.randomUUID(), productId: "bottles", quantity: 3, unitsPerPack: null, netAmountMinor: 1000, pantMinor: null, note: null },
    ],
    movements: [],
  };
  const cans = new Set(["pack", "cans"]);
  const draft = stockPurchaseDraftFrom(voided);

  expect(draft).toMatchObject({
    arrival: localDateTime(new Date(time)), originalEffectiveAt: time, supplier: "Systembolaget", receiptTotal: "-1,50", receiptPant: "", returnedPant: "5,00",
    receiptNote: "Includes snacks", backdatingReason: "",
    lines: [
      { productId: "pack", quantity: "2", unitsPerPack: "6", unitPrice: "10,00", exactNet: "", pantPerCan: "", note: "Discount" },
      { productId: "cans", quantity: "3", unitsPerPack: "", unitPrice: "12,00", exactNet: "", pantPerCan: "1,00", note: "" },
      { productId: "bottles", quantity: "3", unitsPerPack: "", unitPrice: "", exactNet: "10,00", pantPerCan: "", note: "" },
    ],
  });
  const again = receiptAmounts(draft.lines.map((line) => ({ draft: line, isCan: cans.has(line.productId) })));
  expect(again.amounts.map(({ submitted, pantMinor }) => [submitted.netAmountMinor, pantMinor]))
    .toEqual(voided.lines.map(({ netAmountMinor, pantMinor }) => [netAmountMinor, pantMinor]));

  const separatePant = stockPurchaseDraftFrom({ ...voided, pantMinor: 900, lines: [{ ...voided.lines[1]!, pantMinor: 0 }] });
  expect(separatePant).toMatchObject({ receiptPant: "9,00", lines: [{ pantPerCan: "" }] });
  expect(receiptAmounts([{ draft: separatePant.lines[0]!, isCan: true }], 900).amounts[0]!.pantMinor).toBe(0);
});
