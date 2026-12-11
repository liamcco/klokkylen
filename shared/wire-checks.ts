import { isJsonObject, parseEventTime } from "./http-values";

// Small runtime checks for validating JSON responses against their wire types.

export type Check<T> = (value: unknown) => value is T;
export type FieldChecks<T> = { [K in keyof T]-?: Check<T[K]> };

export function hasFields<T>(value: unknown, checks: FieldChecks<T>): value is T {
  return isJsonObject(value) && Object.entries<Check<unknown>>(checks).every(([key, check]) => check(value[key]));
}

export function nullable<T>(check: Check<T>): Check<T | null> {
  return (value): value is T | null => value === null || check(value);
}

export function arrayOf<T>(check: Check<T>): Check<T[]> {
  return (value): value is T[] => Array.isArray(value) && value.every(check);
}

export function oneOf<const T extends string>(...values: T[]): Check<T> {
  return (value): value is T => values.includes(value as T);
}

export const isString: Check<string> = (value): value is string => typeof value === "string";
export const isTimestamp: Check<string> = (value): value is string => parseEventTime(value) !== null;
export const isInteger: Check<number> = (value): value is number => typeof value === "number" && Number.isInteger(value);
export const isFiniteNumber: Check<number> = (value): value is number => typeof value === "number" && Number.isFinite(value);
