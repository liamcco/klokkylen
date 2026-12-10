import { isJsonObject, isRecordId, parseEventTime, parseText } from "./http-values";
import { maxReasonLength } from "./ledger";
import { isStockMovement, parseReason } from "./ledger-wire";
import {
  maxStockQuantity,
  type ExpectedStock,
  type StockCount,
  type StockCountItem,
  type StockCountReport,
  type StockCountSummary,
} from "./stock-counts";
import { arrayOf, hasFields, isFiniteNumber, isInteger, isString, isTimestamp, nullable, oneOf, type Check, type FieldChecks } from "./wire-checks";

type InvalidInput = { error: string; status?: 404 };
type Parsed<T> = { value: T } | InvalidInput;

function isStockQuantity(value: unknown): value is number {
  return isInteger(value) && value >= 0 && value <= maxStockQuantity;
}

const isSignedQuantity: Check<number> = (value): value is number => isInteger(value) && Math.abs(value) <= maxStockQuantity;
const isCost: Check<number> = (value): value is number => isFiniteNumber(value) && value >= 0;

export type StockObservation = { quantity: number; note: string | null };

/** Blank means no note; undefined means an invalid one. */
function parseNote(value: unknown): string | null | undefined {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  return parseText(value, 1000) ?? undefined;
}

export function parseStockObservation({ quantity, note }: Record<string, unknown>): Parsed<StockObservation> {
  if (!isStockQuantity(quantity)) return { error: "Enter a whole quantity of zero or more." };
  const text = parseNote(note);
  return text === undefined ? { error: "Note must contain 1 to 1000 characters." } : { value: { quantity, note: text } };
}

export type StockCountItemInput = StockObservation & { productId: string; openingUnitCostMinor: number | null };

export type StockCountInput = {
  effectiveAt: Date | null;
  partial: boolean;
  items: StockCountItemInput[];
  note: string | null;
  backdatingReason: string | null;
};

/** Reads a stock count request body. */
export function parseStockCountBody(body: Record<string, unknown>): Parsed<StockCountInput> {
  const effectiveAt = body.effectiveAt == null ? null : parseEventTime(body.effectiveAt);
  if (effectiveAt === null && body.effectiveAt != null) return { error: "Enter a valid counted-at time with a time zone." };
  if (typeof body.partial !== "boolean") return { error: "Choose a full or a partial count." };
  if (!Array.isArray(body.items) || !body.items.length) return { error: "Enter a quantity for at least one drink." };

  const items: StockCountItemInput[] = [];
  for (const item of body.items as unknown[]) {
    if (!isJsonObject(item)) return { error: "Send a JSON object." };
    if (typeof item.productId !== "string") return { error: "Choose a drink." };
    if (!isRecordId(item.productId)) return { error: "Record not found.", status: 404 };
    const observation = parseStockObservation(item);
    if ("error" in observation) return observation;
    const { openingUnitCostMinor = null } = item;
    if (openingUnitCostMinor !== null && !isStockQuantity(openingUnitCostMinor)) {
      return { error: "Enter a valid opening unit cost or leave it empty." };
    }
    items.push({ productId: item.productId.toLowerCase(), ...observation.value, openingUnitCostMinor });
  }
  if (new Set(items.map(({ productId }) => productId)).size !== items.length) {
    return { error: "Enter each drink once per count." };
  }
  const note = parseNote(body.note);
  if (note === undefined) return { error: "Note must contain 1 to 1000 characters." };
  const backdatingReason = parseReason(body.backdatingReason);
  if (backdatingReason === undefined) return { error: `The reason must contain at most ${maxReasonLength} characters.` };
  return { value: { effectiveAt, partial: body.partial, items, note, backdatingReason } };
}

const summaryFields = {
  id: isRecordId,
  status: oneOf("saved", "void"),
  effectiveAt: isTimestamp,
  recordedAt: isTimestamp,
  partial: (value): value is boolean => typeof value === "boolean",
  fromReport: (value): value is boolean => typeof value === "boolean",
} satisfies FieldChecks<StockCountSummary>;

export function isStockCountSummary(value: unknown): value is StockCountSummary {
  return hasFields<StockCountSummary>(value, summaryFields);
}

export const isStockCountList: Check<StockCountSummary[]> = arrayOf(isStockCountSummary);

const isCountItem: Check<StockCountItem> = (value): value is StockCountItem => hasFields<StockCountItem>(value, {
  productId: isRecordId,
  productName: isString,
  quantity: isStockQuantity,
  note: nullable(isString),
  expectedQuantity: nullable(isSignedQuantity),
  difference: nullable(isSignedQuantity),
  openingStock: (value): value is boolean => typeof value === "boolean",
  unitCostMinor: nullable(isCost),
  unknownCost: (value): value is boolean => typeof value === "boolean",
});

const isCountReport: Check<StockCountReport> = (value): value is StockCountReport => hasFields<StockCountReport>(value, {
  id: isRecordId,
  productId: isRecordId,
  reportedAt: isTimestamp,
  reportedBy: nullable(isString),
  decision: oneOf("confirmed", "denied"),
  resolvedQuantity: isStockQuantity,
});

export function isStockCount(value: unknown): value is StockCount {
  return hasFields<StockCount>(value, {
    ...summaryFields,
    accountId: nullable(isRecordId),
    savedBy: nullable(isString),
    backdatingReason: nullable(isString),
    voidedAt: nullable(isTimestamp),
    voidedBy: nullable(isString),
    voidReason: nullable(isString),
    note: nullable(isString),
    report: nullable(isCountReport),
    items: arrayOf(isCountItem),
    movements: arrayOf(isStockMovement),
  });
}

export const isExpectedStockList: Check<ExpectedStock[]> = arrayOf((value): value is ExpectedStock =>
  hasFields<ExpectedStock>(value, {
    id: isRecordId,
    name: isString,
    active: (value): value is boolean => typeof value === "boolean",
    expectedStock: nullable(isSignedQuantity),
  }));
