import type { Context } from "hono";
import { isJsonObject, isRecordId, parseEventTime, parseText } from "@klokkylen/contracts/http-values";

export class RequestError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 400) {
    super(message);
  }
}

export function readText(value: unknown, label: string, limit: number): string {
  const text = parseText(value, limit);
  if (text === null) throw new RequestError(`${label} must contain 1 to ${limit} characters.`);
  return text;
}

export function readObject(value: unknown): Record<string, unknown> {
  if (!isJsonObject(value)) {
    throw new RequestError("Send a JSON object.");
  }
  return value;
}

export function recordId(value: string) {
  if (!isRecordId(value)) throw new RequestError("Record not found.", 404);
  return value.toLowerCase();
}

export async function readBody(c: Context) {
  return readObject(await c.req.json<unknown>().catch(() => undefined));
}

export function readEventTime(value: unknown, label: string): Date {
  const time = parseEventTime(value);
  if (!time) throw new RequestError(`Enter a valid ${label} with a time zone.`);
  return time;
}
