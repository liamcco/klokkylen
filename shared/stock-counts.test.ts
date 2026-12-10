import { expect, test } from "bun:test";
import { parseStockCountBody } from "./stock-count-wire";
import { needsZeroCheck } from "./stock-counts";

test("zero check covers drinks with known stock and skips inactive drinks already at zero", () => {
  expect(needsZeroCheck({ active: true, expectedStock: 3 })).toBe(true);
  expect(needsZeroCheck({ active: true, expectedStock: 0 })).toBe(true);
  expect(needsZeroCheck({ active: false, expectedStock: 2 })).toBe(true);
  expect(needsZeroCheck({ active: false, expectedStock: 0 })).toBe(false);
  expect(needsZeroCheck({ active: true, expectedStock: null })).toBe(false);
});

test("stock count input normalizes IDs, date offsets and notes before a write", () => {
  const upperCaseId = "12345678-1234-5678-9ABC-123456789ABC";
  const item = { productId: upperCaseId, quantity: 0, note: "  Reserv  " };
  expect(parseStockCountBody({ partial: false, items: [item], effectiveAt: "2026-12-09T10:00:00+01:00" })).toEqual({
    value: {
      effectiveAt: new Date("2026-12-09T09:00:00Z"), partial: false, note: null, backdatingReason: null,
      items: [{ ...item, productId: upperCaseId.toLowerCase(), note: "Reserv", openingUnitCostMinor: null }],
    },
  });
  expect(parseStockCountBody({ partial: true, items: [{ ...item, openingUnitCostMinor: 1250 }] })).toMatchObject({
    value: { effectiveAt: null, items: [{ openingUnitCostMinor: 1250 }] },
  });
  expect(parseStockCountBody({ partial: true, items: [item], effectiveAt: "2026-02-29T12:00:00Z" })).toHaveProperty("error");
  expect(parseStockCountBody({ items: [item] })).toEqual({ error: "Choose a full or a partial count." });
  expect(parseStockCountBody({ partial: true, items: [{ ...item, openingUnitCostMinor: -1 }] })).toHaveProperty("error");
  expect(parseStockCountBody({ partial: true, items: [item, { ...item, productId: upperCaseId.toLowerCase() }] })).toEqual({
    error: "Enter each drink once per count.",
  });
});
