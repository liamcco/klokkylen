import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { historyEventSearchLimit, readHistoryActor, readHistoryDate, readHistoryEventKind, readHistoryProductId, readHistoryRange, readHistoryTag } from "@klokkylen/contracts/history";
import { RequestError, readEventTime, readText, recordId } from "../http-input";
import { historyActors, historyEvents, type EventCursor } from "./queries";
import { inventoryHistory } from "./inventory";

function rangeFrom(value = "30") {
  const range = readHistoryRange(value);
  if (!range) throw new RequestError("Choose a history range of 24 hours, 7, 30, 90, or 365 days, or all time.");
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
  const [at, kind, id, auditKey, extra] = value.split(",");
  const eventKind = readHistoryEventKind(kind);
  if (!at || !eventKind || !id || extra !== undefined || (auditKey !== undefined &&
    !/^\d{1,10}(?::[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})?$/i.test(auditKey))) {
    throw new RequestError("Invalid event page.");
  }
  return { at: historyTime(at), kind: eventKind, id: recordId(id), auditKey };
}

function dateFrom(value: string | undefined) {
  if (value === undefined) return undefined;
  const date = readHistoryDate(value);
  if (!date) throw new RequestError("Enter a valid history date.");
  return date;
}

function readFilters<T>(values: string[] | undefined, read: (value: string) => T | undefined, label: string) {
  return values?.map((value) => {
    const filter = read(value);
    if (filter === undefined) throw new RequestError(`Choose a valid ${label}.`);
    return filter;
  });
}

export function historyRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono();
  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    const range = rangeFrom(c.req.query("range"));
    if (!db) return c.json({ error: "History database is unavailable." }, 503);
    return c.json(await inventoryHistory(db, range));
  });
  routes.get("/events/actors", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!db) return c.json({ error: "History database is unavailable." }, 503);
    return c.json(await historyActors(db));
  });
  routes.get("/events", async (c) => {
    c.header("Cache-Control", "no-store");
    const range = rangeFrom(c.req.query("range"));
    const requestedAt = c.req.query("at");
    const at = requestedAt === undefined ? undefined : historyTime(requestedAt);
    const older = readCursor(c.req.query("older"));
    const newer = readCursor(c.req.query("newer"));
    if (older && newer) throw new RequestError("Choose one event page.");
    const requestedKind = c.req.query("kind");
    const kind = readHistoryEventKind(requestedKind);
    if (requestedKind !== undefined && !kind) throw new RequestError("Choose a valid event type.");
    const requestedProduct = c.req.query("productId");
    const productId = readHistoryProductId(requestedProduct);
    if (requestedProduct !== undefined && !productId) throw new RequestError("Choose a valid product.");
    const from = dateFrom(c.req.query("from"));
    const through = dateFrom(c.req.query("through"));
    if (from && through && from > through) throw new RequestError("Choose an end date on or after the start date.");
    const query = c.req.query("q")?.trim();
    const q = query ? readText(query, "Search", historyEventSearchLimit) : undefined;
    if (!db) return c.json({ error: "History database is unavailable." }, 503);
    return c.json(await historyEvents(db, range, {
      at, older, newer, kind, productId, from, through, q,
      by: readFilters(c.req.queries("by"), readHistoryActor, "person"),
      actions: readFilters(c.req.queries("actions"), readHistoryEventKind, "event type"),
      products: readFilters(c.req.queries("products"), readHistoryProductId, "product"),
      tags: readFilters(c.req.queries("tags"), readHistoryTag, "tag"),
      liquorOnly: c.req.query("scope") === "liquor",
    }));
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    return c.json({ error: "Could not load inventory history." }, 500);
  });
  return routes;
}
