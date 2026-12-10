import { isJsonObject, isRecordId, parseEventTime, parseText } from "./http-values";
import { maxReasonLength, type StockMovement } from "./ledger";
import { parseReason } from "./ledger-wire";
import { maxStockQuantity } from "./stock-counts";
import {
  arrayOf, hasFields, isFiniteNumber, isInteger, isString, isTimestamp, nullable, oneOf, type Check,
} from "./wire-checks";
import {
  wasteReasons, type WasteReason, type WriteOff, type WriteOffKind, type WriteOffLine, type WriteOffSummary,
} from "./write-offs";

type Parsed<T> = { value: T } | { error: string; status?: 404 };

export type WriteOffInput = {
  effectiveAt: Date;
  reason: WasteReason | null;
  lines: WriteOffLine[];
  note: string | null;
  backdatingReason: string | null;
};

function parseNote(value: unknown): string | null | undefined {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  return parseText(value, 1000) ?? undefined;
}

function parseLine(line: unknown): Parsed<WriteOffLine> {
  if (!isJsonObject(line)) return { error: "Send a JSON object." };
  if (typeof line.productId !== "string") return { error: "Choose a drink for each line." };
  if (!isRecordId(line.productId)) return { error: "Record not found.", status: 404 };
  const { bottleId, amountCl, quantity } = line;
  const note = parseNote(line.note);
  if (note === undefined) return { error: "Line note must contain 1 to 1000 characters." };
  const productId = line.productId.toLowerCase();
  if (bottleId !== undefined || amountCl !== undefined) {
    if (!isRecordId(bottleId) || !isFiniteNumber(amountCl) || quantity !== undefined) {
      return { error: "Choose a bottle and enter an amount in cl." };
    }
    const ml = Math.round(amountCl * 10);
    if (ml / 10 !== amountCl || ml < 1 || ml > maxStockQuantity) {
      return { error: "Enter a positive amount in cl to one decimal place." };
    }
    return { value: { productId, quantity: ml, note, bottleId: bottleId.toLowerCase() } };
  }
  if (!isInteger(quantity) || quantity < 1 || quantity > maxStockQuantity) return { error: "Enter a valid quantity." };
  return { value: { productId, quantity, note } };
}

/** Reads a Svinn or Representation request body. Svinn requires a reason category; Representation takes none. */
export function parseWriteOffBody(kind: WriteOffKind, body: Record<string, unknown>): Parsed<WriteOffInput> {
  const effectiveAt = parseEventTime(body.effectiveAt);
  if (!effectiveAt) return { error: "Enter a valid effective time with a time zone." };
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) {
    return { error: "Enter between 1 and 100 lines." };
  }
  const lines: WriteOffLine[] = [];
  for (const entry of body.lines as unknown[]) {
    const line = parseLine(entry);
    if ("error" in line) return line;
    lines.push(line.value);
  }
  let reason: WasteReason | null = null;
  if (kind === "waste") {
    if (!wasteReasons.includes(body.reason as WasteReason)) return { error: "Choose a reason: broken, expired or spilt." };
    reason = body.reason as WasteReason;
  } else if (body.reason != null) {
    return { error: "Representation has no reason category." };
  }
  const note = parseNote(body.note);
  if (note === undefined) return { error: "Note must contain 1 to 1000 characters." };
  const backdatingReason = parseReason(body.backdatingReason);
  if (backdatingReason === undefined) return { error: `The reason must contain at most ${maxReasonLength} characters.` };
  return { value: { effectiveAt, reason, lines, note, backdatingReason } };
}

const isQuantity: Check<number> = (value): value is number => isInteger(value) && value >= 0 && value <= maxStockQuantity;
const isSignedQuantity: Check<number> = (value): value is number => isInteger(value) && Math.abs(value) <= maxStockQuantity;
const isCost: Check<number> = (value): value is number => isFiniteNumber(value) && value >= 0;

const summaryFields = {
  id: isRecordId,
  kind: oneOf<WriteOffKind>("waste", "representation"),
  status: oneOf("saved", "void"),
  effectiveAt: isTimestamp,
  recordedAt: isTimestamp,
  reason: nullable(oneOf<WasteReason>(...wasteReasons)),
};

export function isWriteOffSummary(value: unknown): value is WriteOffSummary {
  return hasFields<WriteOffSummary>(value, summaryFields);
}

const isMovement: Check<StockMovement> = (value): value is StockMovement => hasFields<StockMovement>(value, {
  productId: isRecordId,
  bottleId: nullable(isRecordId),
  quantity: isSignedQuantity,
  unitCostMinor: isCost,
  balanceBefore: isSignedQuantity,
  balanceAfter: isSignedQuantity,
  averageCostAfterMinor: isCost,
});

const isLine: Check<WriteOff["lines"][number]> = (value): value is WriteOff["lines"][number] =>
  hasFields<WriteOff["lines"][number]>(value, {
    id: isRecordId, productId: isRecordId, quantity: isQuantity, note: nullable(isString),
    bottleId: (value): value is string | undefined => value === undefined || isRecordId(value),
  });

export function isWriteOff(value: unknown): value is WriteOff {
  return hasFields<WriteOff>(value, {
    ...summaryFields,
    accountId: nullable(isRecordId),
    savedBy: nullable(isString),
    backdatingReason: nullable(isString),
    voidedAt: nullable(isTimestamp),
    voidedBy: nullable(isString),
    voidReason: nullable(isString),
    note: nullable(isString),
    lines: arrayOf(isLine),
    movements: arrayOf(isMovement),
  });
}

export const isWriteOffList: Check<WriteOffSummary[]> = arrayOf(isWriteOffSummary);
