import { isJsonObject, isRecordId } from "./http-values";
import type { Price, PriceEntry } from "./catalogue";
import { arrayOf, hasFields, isInteger, isString, isTimestamp, nullable, oneOf } from "./wire-checks";

export const maxPriceMinor = 2147483647;

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return false;
  const date = new Date(value);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function parsePriceBody(body: unknown): { value: Price } | { error: string } {
  if (!isJsonObject(body)) return { error: "Enter a valid selling price in SEK." };
  const { amountMinor, effectiveDate } = body;
  if (typeof amountMinor !== "number" || !Number.isInteger(amountMinor) || amountMinor < 0 || amountMinor > maxPriceMinor) {
    return { error: "Enter a valid selling price in SEK." };
  }
  if (!isCalendarDate(effectiveDate)) return { error: "Enter a valid effective date." };
  return { value: { amountMinor, effectiveDate } };
}

export function isPriceEntry(value: unknown): value is PriceEntry {
  return hasFields<PriceEntry>(value, {
    id: isRecordId,
    status: oneOf("saved", "void"),
    amountMinor: isInteger,
    effectiveDate: isCalendarDate,
    savedAt: isTimestamp,
    savedBy: nullable(isString),
    voidedAt: nullable(isTimestamp),
    voidedBy: nullable(isString),
    voidReason: nullable(isString),
  });
}

export const isPriceEntryList = arrayOf(isPriceEntry);
