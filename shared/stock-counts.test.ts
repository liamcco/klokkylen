import { expect, test } from "bun:test";
import { needsZeroCheck } from "./stock-counts";

test("zero check covers drinks with known stock and skips inactive drinks already at zero", () => {
  expect(needsZeroCheck({ active: true, expectedStock: 3 })).toBe(true);
  expect(needsZeroCheck({ active: true, expectedStock: 0 })).toBe(true);
  expect(needsZeroCheck({ active: false, expectedStock: 2 })).toBe(true);
  expect(needsZeroCheck({ active: false, expectedStock: 0 })).toBe(false);
  expect(needsZeroCheck({ active: true, expectedStock: null })).toBe(false);
});
