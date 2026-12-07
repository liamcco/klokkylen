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
