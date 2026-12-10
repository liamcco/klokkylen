import { expect, test } from "bun:test";
import type { ExpectedStock } from "@klokkylen/contracts/stock-counts";
import { countReview, isLargeDifference } from "./count-review";

const drink = (id: string, expectedStock: number | null, active = true): ExpectedStock => ({ id, name: id, active, expectedStock });

const expected = [
  drink("lager", 24),
  drink("cider", 10),
  drink("stout", null),
  drink("porter", 3),
  drink("ipa", 0),
  drink("retired", 0, false),
  drink("retired-left", 2, false),
];

test("the review compares each counted drink with its expected stock, marking drinks without history as Opening stock", () => {
  const counted = [{ productId: "lager", quantity: 18 }, { productId: "cider", quantity: 11 }, { productId: "stout", quantity: 6 }];
  expect(countReview(counted, expected, true)).toEqual({
    rows: [
      { productId: "lager", counted: 18, expected: 24, difference: -6, large: true, openingStock: false },
      { productId: "cider", counted: 11, expected: 10, difference: 1, large: false, openingStock: false },
      { productId: "stout", counted: 6, expected: null, difference: null, large: false, openingStock: true },
    ],
    zeroCheck: [],
  });
});

test("a full count's Zero check lists uncounted drinks with expected stock, inactive ones only while some is expected", () => {
  const { zeroCheck } = countReview([{ productId: "lager", quantity: 24 }], expected, false);
  expect(zeroCheck.map(({ id }) => id)).toEqual(["cider", "porter", "ipa", "retired-left"]);
});

test("large differences need at least 3 units and a fifth of the expected stock", () => {
  expect(isLargeDifference(10, -2)).toBe(false);
  expect(isLargeDifference(10, 3)).toBe(true);
  expect(isLargeDifference(40, -7)).toBe(false);
  expect(isLargeDifference(40, -8)).toBe(true);
  expect(isLargeDifference(0, 3)).toBe(true);
  expect(isLargeDifference(-4, 2)).toBe(false);
});
