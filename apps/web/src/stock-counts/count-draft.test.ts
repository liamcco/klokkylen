import { expect, test } from "bun:test";
import type { StockCount } from "@klokkylen/contracts/stock-counts";
import { localDateTime } from "~/shared/date-time";
import {
  discardStockCountDraft, emptyStockCountDraft, keepStockCountDraft, readStockCountDraft, stockCountBody, stockCountDraftFrom,
  stockCountDraftKey,
} from "./count-draft";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

const lager = "11111111-1111-4111-8111-111111111111";
const stout = "22222222-2222-4222-8222-222222222222";

test("an unfinished count is kept on the device until it is saved or cleared", () => {
  const storage = memoryStorage();
  expect(readStockCountDraft(storage)).toBeNull();
  const draft = {
    ...emptyStockCountDraft(), countedAt: "2026-12-01T18:30",
    items: [{ productId: lager, quantity: "12", note: "Reserv", openingCost: "" }],
    bottles: [{ bottleId: lager, remainingMl: 420 }],
    foundBottles: [{ key: "found", productId: stout, remainingMl: 350 }],
  };
  keepStockCountDraft(storage, draft);
  expect(readStockCountDraft(storage)).toEqual(draft);
  discardStockCountDraft(storage);
  expect(readStockCountDraft(storage)).toBeNull();
});

test("a stored count from another version, or a refusing device, is ignored", () => {
  expect(readStockCountDraft(memoryStorage({ [stockCountDraftKey]: "{" }))).toBeNull();
  expect(readStockCountDraft(memoryStorage({ [stockCountDraftKey]: JSON.stringify({ items: [{ productId: lager }] }) }))).toBeNull();
  const refusing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => {} };
  expect(readStockCountDraft(refusing)).toBeNull();
  expect(() => keepStockCountDraft(refusing, emptyStockCountDraft())).not.toThrow();
});

test("the request saves counted quantities, notes and Opening stock costs, at the time saved unless a time is given", () => {
  const draft = {
    ...emptyStockCountDraft(), note: " Kvällsräkning ",
    items: [
      { productId: lager, quantity: "12", note: "", openingCost: "9,50" },
      { productId: stout, quantity: "0", note: " Tomt ", openingCost: "" },
    ],
  };
  expect(stockCountBody(draft, true, new Set([lager]))).toEqual({
    partial: true, note: "Kvällsräkning", backdatingReason: null,
    items: [
      { productId: lager, quantity: 12, note: null, openingUnitCostMinor: 950 },
      { productId: stout, quantity: 0, note: "Tomt" },
    ],
  });
  const counted = new Date(Date.now() - 10 * 86_400_000);
  const backdated = stockCountBody({ ...draft, countedAt: localDateTime(counted), backdatingReason: "Glömde spara" }, false, new Set());
  expect(backdated).toMatchObject({ partial: false, backdatingReason: "Glömde spara" });
  expect(Math.abs(Date.parse(backdated.effectiveAt!) - counted.valueOf())).toBeLessThan(1000);
  expect(backdated.items[0]).not.toHaveProperty("openingUnitCostMinor");
});

test("Makulera och gör om fills the form with the voided count's quantities, notes and time", () => {
  const count = {
    effectiveAt: "2026-12-01T17:30:00.123Z", note: "Kvällsräkning",
    bottles: [
      { bottleId: stout, remainingMl: 0, found: false },
      { bottleId: lager, productId: stout, remainingMl: 420, found: true },
    ],
    items: [
      { productId: lager, quantity: 12, note: null, openingStock: true, unitCostMinor: 950 },
      { productId: stout, quantity: 0, note: "Tomt", openingStock: false, unitCostMinor: 1000 },
    ],
  } as unknown as StockCount;
  const draft = stockCountDraftFrom(count);
  expect(draft).toEqual({
    countedAt: localDateTime(new Date(count.effectiveAt)), originalEffectiveAt: count.effectiveAt,
    note: "Kvällsräkning", backdatingReason: "",
    bottles: [{ bottleId: stout, remainingMl: 0 }],
    foundBottles: [{ key: lager, productId: stout, remainingMl: 420 }],
    items: [
      { productId: lager, quantity: "12", note: "", openingCost: "9,50" },
      { productId: stout, quantity: "0", note: "Tomt", openingCost: "" },
    ],
  });
  expect(stockCountBody(draft, true, new Set())).toMatchObject({
    effectiveAt: count.effectiveAt,
    bottles: [{ bottleId: stout, remainingMl: 0 }],
    foundBottles: [{ productId: stout, remainingMl: 420 }],
  });
});
