import { isJsonObject, isRecordId, parseEventTime, parseText } from "./http-values";
import {
  maxStockQuantity,
  type SavedStockCount,
  type SaveStockCountBody,
  type StockCountCorrection,
  type StockCountDetail,
  type StockCountItem,
  type StockObservation,
} from "./stock-counts";

type InvalidInput = { error: string; status?: 404 };
type Parsed<T> = { value: T } | InvalidInput;

function isNonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isStockQuantity(value: unknown): value is number {
  return isNonnegativeInteger(value) && value <= maxStockQuantity;
}

export function parseStockObservation({ quantity, note }: Record<string, unknown>): Parsed<StockObservation> {
  if (!isStockQuantity(quantity)) return { error: "Enter a whole quantity of zero or more." };
  if (note == null || (typeof note === "string" && !note.trim())) return { value: { quantity, note: null } };
  const text = parseText(note, 1000);
  return text === null ? { error: "Note must contain 1 to 1000 characters." } : { value: { quantity, note: text } };
}

type CountItemInput = Required<SaveStockCountBody["items"][number]>;
type CountInput = Omit<SaveStockCountBody, "countedAt" | "items"> & { countedAt?: Date; items: CountItemInput[] };

export function parseStockCountBody(body: Record<string, unknown>): Parsed<CountInput> {
  const countedAt = body.countedAt === undefined ? undefined : parseEventTime(body.countedAt);
  if (countedAt === null) return { error: "Enter a valid counted-at time with a time zone." };
  if (!Array.isArray(body.items) || !body.items.length) return { error: "Enter a quantity for at least one drink." };

  const items: CountItemInput[] = [];
  for (const item of body.items as unknown[]) {
    if (!isJsonObject(item)) return { error: "Send a JSON object." };
    if (typeof item.productId !== "string") return { error: "Choose a drink." };
    if (!isRecordId(item.productId)) return { error: "Record not found.", status: 404 };
    const observation = parseStockObservation(item);
    if ("error" in observation) return observation;
    items.push({ productId: item.productId.toLowerCase(), ...observation.value });
  }
  if (new Set(items.map(({ productId }) => productId)).size !== items.length) {
    return { error: "Enter each drink once per count." };
  }
  return { value: { countedAt, items } };
}

type Check<T> = (value: unknown) => value is T;
type FieldChecks<T> = { [K in keyof T]-?: Check<T[K]> };

function hasFields<T>(value: unknown, checks: FieldChecks<T>): value is T {
  return isJsonObject(value) && Object.entries<Check<unknown>>(checks).every(([key, check]) => check(value[key]));
}

function nullable<T>(check: Check<T>): Check<T | null> {
  return (value): value is T | null => value === null || check(value);
}

function arrayOf<T>(check: Check<T>): Check<T[]> {
  return (value): value is T[] => Array.isArray(value) && value.every(check);
}

const isString: Check<string> = (value): value is string => typeof value === "string";
const isTimestamp: Check<string> = (value): value is string => parseEventTime(value) !== null;
const isRevision: Check<number> = (value): value is number => isStockQuantity(value) && value > 0;
const isReportDecision: Check<"confirmed" | "denied"> = (value): value is "confirmed" | "denied" =>
  value === "confirmed" || value === "denied";

const savedCountFields = {
  id: isRecordId,
  countedAt: isTimestamp,
  savedAt: isTimestamp,
  accountId: nullable(isRecordId),
} satisfies FieldChecks<SavedStockCount>;

export function isSavedStockCount(value: unknown): value is SavedStockCount {
  return hasFields<SavedStockCount>(value, savedCountFields);
}

function isCountCorrection(value: unknown): value is StockCountCorrection {
  return hasFields<StockCountCorrection>(value, {
    revision: isRevision,
    previousQuantity: isStockQuantity,
    previousOpeningUnitCostMinor: nullable(isStockQuantity),
    previousNote: nullable(isString),
    reason: nullable(isString),
    correctedBy: nullable(isString),
    correctedAt: isTimestamp,
  });
}

function isCountItem(value: unknown): value is StockCountItem {
  return hasFields<StockCountItem>(value, {
    productId: isRecordId,
    productName: isString,
    quantity: isStockQuantity,
    note: nullable(isString),
    openingUnitCostMinor: nullable(isStockQuantity),
    openingCostCountId: nullable(isRecordId),
    revision: isRevision,
    previousCountedAt: nullable(isTimestamp),
    expectedQuantity: nullable(isNonnegativeInteger),
    inferredSales: isNonnegativeInteger,
    stockAdjustment: isNonnegativeInteger,
    corrections: arrayOf(isCountCorrection),
  });
}

type CountReport = NonNullable<StockCountDetail["report"]>;
function isCountReport(value: unknown): value is CountReport {
  return hasFields<CountReport>(value, {
    id: isRecordId,
    productId: isRecordId,
    reportedAt: isTimestamp,
    reportedBy: nullable(isString),
    decision: isReportDecision,
    resolvedQuantity: isStockQuantity,
  });
}

export function isStockCountDetail(value: unknown): value is StockCountDetail {
  return hasFields<StockCountDetail>(value, {
    ...savedCountFields,
    savedBy: nullable(isString),
    report: nullable(isCountReport),
    items: arrayOf(isCountItem),
  });
}
