import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { historyRanges } from "../../../../shared/history";
import { inventoryHistory } from "./queries";

export function historyRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono();
  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    const requestedRange = c.req.query("range") ?? "30";
    const range = historyRanges.find((option) => option === requestedRange);
    if (!range) {
      return c.json({ error: "Choose a history range of 30 days, 90 days, or all time." }, 400);
    }
    if (!db) return c.json({ error: "History database is unavailable." }, 503);
    return c.json(await inventoryHistory(db, range));
  });
  routes.onError((error, c) => {
    console.error("History request failed", error);
    return c.json({ error: "Could not load inventory history." }, 500);
  });
  return routes;
}
