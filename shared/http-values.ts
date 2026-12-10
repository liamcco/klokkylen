const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isRecordId(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

export function parseEventTime(value: unknown): Date | null {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const datePart = value.slice(0, 10);
  const day = new Date(datePart);
  const time = new Date(value);
  return datePart >= "0001-01-01" && !Number.isNaN(day.valueOf()) &&
    day.toISOString().slice(0, 10) === datePart && !Number.isNaN(time.valueOf()) ? time : null;
}

export function parseText(value: unknown, limit: number): string | null {
  return typeof value === "string" && value.trim() && value.length <= limit && !value.includes("\0") ? value.trim() : null;
}

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
