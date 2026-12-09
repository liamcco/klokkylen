import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { historyEventKinds, readHistoryRange } from "@klokkylen/contracts/history";
import { RequestError, readEventTime, recordId } from "../http-input";
import { historyEvents, inventoryHistory, type EventCursor } from "./queries";

function rangeFrom(value = "30") {
  const range = readHistoryRange(value);
  if (!range) throw new RequestError("Choose a history range of 7, 30, 90, or 365 days, or all time.");
  return range;
}

function historyTime(value: string) {
  // PostgreSQL may emit microseconds. Validate the timestamp and preserve its precision for comparisons.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new RequestError("Enter a valid event time with a time zone.");
  }
  readEventTime(value.replace(/(\.\d{3})\d+/, "$1"), "event time");
  return value;
}

function readCursor(value: string | undefined): EventCursor | undefined {
  if (value === undefined) return undefined;
  const [at, kind, id, extra] = value.split(",");
  const eventKind = historyEventKinds.find((option) => option === kind);
  if (!at || !eventKind || !id || extra !== undefined) throw new RequestError("Invalid event page.");
  return { at: historyTime(at), kind: eventKind, id: recordId(id) };
}

export function historyRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono();
  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    const range = rangeFrom(c.req.query("range"));
    if (!db) return c.json({ error: "History database is unavailable." }, 503);
    return c.json(await inventoryHistory(db, range));
  });
  routes.get("/events", async (c) => {
    c.header("Cache-Control", "no-store");
    const range = rangeFrom(c.req.query("range"));
    const requestedAt = c.req.query("at");
    const at = requestedAt === undefined ? undefined : historyTime(requestedAt);
    const older = readCursor(c.req.query("older"));
    const newer = readCursor(c.req.query("newer"));
    if (older && newer) throw new RequestError("Choose one event page.");
    if (!db) return c.json({ error: "History database is unavailable." }, 503);
    return c.json(await historyEvents(db, range, { at, older, newer, liquorOnly: c.req.query("scope") === "liquor" }));
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    console.error("History request failed", error);
    return c.json({ error: "Could not load inventory history." }, 500);
  });
  return routes;
}
