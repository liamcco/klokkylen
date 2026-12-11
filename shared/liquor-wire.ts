import { isRecordId, parseEventTime } from "./http-values";
import { maxReasonLength } from "./ledger";
import { parseReason } from "./ledger-wire";
import type { BottleActionResult, LiquorBottle, LiquorProduct, LiquorProductDetail } from "./liquor";
import { arrayOf, hasFields, isFiniteNumber, isInteger, isString, isTimestamp, nullable, oneOf, type Check } from "./wire-checks";

export type BottleActionInput = { effectiveAt: Date | null; backdatingReason: string | null };

/** Reads an Öppna or Töm request body. */
export function parseBottleActionBody(body: Record<string, unknown>): { value: BottleActionInput } | { error: string } {
  let effectiveAt: Date | null = null;
  if (body.effectiveAt != null) {
    effectiveAt = parseEventTime(body.effectiveAt);
    if (!effectiveAt) return { error: "Enter a valid effective time with a time zone." };
  }
  const backdatingReason = parseReason(body.backdatingReason);
  if (backdatingReason === undefined) return { error: `The reason must contain at most ${maxReasonLength} characters.` };
  return { value: { effectiveAt, backdatingReason } };
}

const isMl: Check<number> = (value): value is number => isInteger(value);
const isCount: Check<number> = (value): value is number => isInteger(value) && value >= 0;

const isLiquorProduct: Check<LiquorProduct> = (value): value is LiquorProduct => hasFields<LiquorProduct>(value, {
  id: isRecordId,
  name: isString,
  imageUrl: nullable(isString),
  tags: arrayOf(isString),
  volumeMl: nullable(isCount),
  remainingMl: isMl,
  opened: isCount,
  unopened: isCount,
  hasPastStock: (value): value is boolean => typeof value === "boolean",
});

export const isLiquorProductList = arrayOf(isLiquorProduct);

const isLiquorBottle: Check<LiquorBottle> = (value): value is LiquorBottle => hasFields<LiquorBottle>(value, {
  id: isRecordId,
  stockPurchaseId: nullable(isRecordId),
  stockCountId: (value): value is string | undefined => value === undefined || isRecordId(value),
  arrivedAt: isTimestamp,
  volumeMl: isCount,
  remainingMl: isMl,
  costMinor: (value): value is number => isFiniteNumber(value) && value >= 0,
  status: oneOf("unopened", "opened", "empty"),
  openedAt: nullable(isTimestamp),
  openingId: nullable(isRecordId),
  emptyingId: nullable(isRecordId),
});

export function isLiquorProductDetail(value: unknown): value is LiquorProductDetail {
  return hasFields<LiquorProductDetail>(value, { bottles: arrayOf(isLiquorBottle) });
}

export function isBottleActionResult(value: unknown): value is BottleActionResult {
  return hasFields<BottleActionResult>(value, {
    id: isRecordId,
    kind: oneOf("bottle-opening", "bottle-emptying"),
    bottle: isLiquorBottle,
  });
}
