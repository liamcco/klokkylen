import { isRecordId, parseText } from "./http-values";
import { maxReasonLength, type RecordKind, type StockMovement, type VoidedRecord, type VoidRecordBody } from "./ledger";
import { maxStockQuantity } from "./stock-counts";
import { hasFields, isFiniteNumber, isInteger, isString, isTimestamp, nullable, oneOf, type Check } from "./wire-checks";

/**
 * Reads an optional reason for a record: blank means none, otherwise it must be text within the limit.
 * Returns undefined for an invalid reason.
 */
export function parseReason(value: unknown): string | null | undefined {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  return parseText(value, maxReasonLength) ?? undefined;
}

export function parseVoidRecordBody(body: Record<string, unknown>):
  { value: VoidRecordBody } | { error: string; code: "INVALID_INPUT" | "REASON_REQUIRED" } {
  const reason = parseReason(body.reason);
  if (reason === undefined) return { error: `The reason must contain at most ${maxReasonLength} characters.`, code: "INVALID_INPUT" };
  if (reason === null) return { error: "Enter a reason for voiding the record.", code: "REASON_REQUIRED" };
  return { value: { reason } };
}

const isRecordKind = oneOf<RecordKind>(
  "stock-purchase", "stock-count", "waste", "representation", "bottle-opening", "bottle-emptying", "price", "sale",
);

export function isVoidedRecord(value: unknown): value is VoidedRecord {
  return hasFields<VoidedRecord>(value, {
    id: isRecordId,
    kind: isRecordKind,
    status: oneOf("void"),
    effectiveAt: isTimestamp,
    recordedAt: isTimestamp,
    voidedAt: isTimestamp,
    voidedBy: nullable(isString),
    voidReason: isString,
  });
}

const isSignedQuantity: Check<number> = (value): value is number => isInteger(value) && Math.abs(value) <= maxStockQuantity;
const isCost: Check<number> = (value): value is number => isFiniteNumber(value) && value >= 0;

export const isStockMovement: Check<StockMovement> = (value): value is StockMovement => hasFields<StockMovement>(value, {
  productId: isRecordId,
  bottleId: nullable(isRecordId),
  quantity: isSignedQuantity,
  unitCostMinor: isCost,
  balanceBefore: isSignedQuantity,
  balanceAfter: isSignedQuantity,
  averageCostAfterMinor: isCost,
});

import type { RecordDetail, RecordSummary } from "./ledger";
import { arrayOf } from "./wire-checks";
const isBoolean: Check<boolean> = (value): value is boolean => typeof value === "boolean";
const detailFields = {
  id: isRecordId, kind: isRecordKind, status: oneOf("saved", "void"), effectiveAt: isTimestamp,
  recordedAt: isTimestamp, savedBy: nullable(isString), voidedAt: nullable(isTimestamp),
  voidedBy: nullable(isString), voidReason: nullable(isString), fromReport: isBoolean, supplierName: nullable(isString),
};
const summaryFields = { ...detailFields, productNames: arrayOf(isString), priceMinor: nullable(isInteger) };
export const isRecordSummary: Check<RecordSummary> = (value): value is RecordSummary => hasFields<RecordSummary>(value, summaryFields);
export const isRecordList = arrayOf(isRecordSummary);
export const isRecordActorList = arrayOf((item): item is { value: string; label: string } => hasFields(item, { value: isString, label: isString }));
export const isRecordDetail: Check<RecordDetail> = (value): value is RecordDetail => hasFields<RecordDetail>(value, {
  ...detailFields, note: nullable(isString), backdatingReason: nullable(isString),
  price: nullable((item): item is NonNullable<RecordDetail["price"]> => hasFields(item, {
    productId: isRecordId, amountMinor: isInteger, effectiveDate: isString,
  })),
  bottleAction: nullable((item): item is NonNullable<RecordDetail["bottleAction"]> => hasFields(item, {
    productId: isRecordId, bottleId: isRecordId,
  })),
  movements: arrayOf((item): item is RecordDetail["movements"][number] => hasFields(item, {
    productId: isRecordId, productName: isString, bottleId: nullable(isRecordId), quantity: isInteger,
    balanceBefore: isInteger, balanceAfter: isInteger,
  })),
});
