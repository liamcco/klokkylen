import { needsZeroCheck, type BottleObservation, type ExpectedBottle, type ExpectedStock } from "@klokkylen/contracts/stock-counts";

export type ReviewRow = {
  productId: string;
  counted: number;
  /** Null while the drink has no history: the count records its Opening stock. */
  expected: number | null;
  difference: number | null;
  large: boolean;
  openingStock: boolean;
};

/** A count difference worth a recount: at least 3 units and at least a fifth of the expected stock. */
export function isLargeDifference(expected: number, difference: number) {
  return Math.abs(difference) >= Math.max(3, Math.ceil(Math.abs(expected) / 5));
}

/**
 * The Count review: counted, expected and the count difference of each counted drink, and for a full count the Zero
 * check of uncounted drinks that must be confirmed as zero or given a quantity.
 */
export function countReview(counted: { productId: string; quantity: number }[], expectedStock: ExpectedStock[], partial: boolean) {
  const expectedById = new Map(expectedStock.map((drink) => [drink.id, drink.expectedStock]));
  const rows = counted.map(({ productId, quantity }): ReviewRow => {
    const expected = expectedById.get(productId) ?? null;
    const difference = expected === null ? null : quantity - expected;
    return {
      productId, counted: quantity, expected, difference,
      large: expected !== null && difference !== null && isLargeDifference(expected, difference),
      openingStock: expected === null,
    };
  });
  const countedIds = new Set(counted.map(({ productId }) => productId));
  const zeroCheck = partial ? [] : expectedStock.filter((drink) => !countedIds.has(drink.id) && needsZeroCheck(drink));
  return { rows, zeroCheck };
}


export function fillMillilitres(volumeMl: number, percent: number) {
  return Math.round(volumeMl * percent / 100);
}

export function bottleReview(counted: BottleObservation[], expected: ExpectedBottle[], partial: boolean) {
  const estimates = new Map(counted.map(({ bottleId, remainingMl }) => [bottleId, remainingMl]));
  return {
    rows: expected.flatMap((bottle) => {
      const estimatedMl = estimates.get(bottle.bottleId);
      return estimatedMl === undefined ? [] : [{ ...bottle, estimatedMl, differenceMl: estimatedMl - bottle.remainingMl }];
    }),
    zeroCheck: partial ? [] : expected.filter(({ bottleId }) => !estimates.has(bottleId)),
  };
}
