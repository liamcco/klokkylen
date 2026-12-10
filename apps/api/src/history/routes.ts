import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { readHistoryRange } from "@klokkylen/contracts/history";
import { RequestError } from "../http-input";
import { inventoryHistory } from "./inventory";

function rangeFrom(value = "30") {
  const range = readHistoryRange(value);
  if (!range) throw new RequestError("Choose a history range of 24 hours, 7, 30, 90, or 365 days, or all time.");
  return range;
}

export function historyRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono();
  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    const range = rangeFrom(c.req.query("range"));
    if (!db) return c.json({ error: "History database is unavailable." }, 503);
    return c.json(await inventoryHistory(db, range));
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    return c.json({ error: "Could not load inventory history." }, 500);
  });
  return routes;
}
