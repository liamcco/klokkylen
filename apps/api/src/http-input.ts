import type { Context } from "hono";

export class RequestError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 400) {
    super(message);
  }
}

export function readText(value: unknown, label: string, limit: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit || value.includes("\0")) {
    throw new RequestError(`${label} must contain 1 to ${limit} characters.`);
  }
  return value.trim();
}

export function readObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new RequestError("Send a JSON object.");
  }
  return value as Record<string, unknown>;
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function recordId(value: string) {
  if (!uuid.test(value)) throw new RequestError("Record not found.", 404);
  return value.toLowerCase();
}

export async function readBody(c: Context) {
  return readObject(await c.req.json<unknown>().catch(() => undefined));
}

export function readEventTime(value: unknown, label: string): Date {
  if (typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    const datePart = value.slice(0, 10);
    const day = new Date(datePart);
    const time = new Date(value);
    if (datePart >= "0001-01-01" && !Number.isNaN(day.valueOf()) &&
        day.toISOString().slice(0, 10) === datePart && !Number.isNaN(time.valueOf())) {
      return time;
    }
  }

  throw new RequestError(`Enter a valid ${label} with a time zone.`);
}
