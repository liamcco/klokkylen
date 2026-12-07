import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { RequestError, readEventTime } from "../http-input";
import { valuationAt } from "./queries";

export function valuationRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono();
  routes.get("/", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!db) return c.json({ error: "Valuation database is unavailable." }, 503);
    const requestedAt = c.req.query("at");
    const at = requestedAt === undefined ? new Date() : readEventTime(requestedAt, "valuation time");
    return c.json(await valuationAt(db, at));
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    console.error("Valuation request failed", error);
    return c.json({ error: "Could not calculate inventory valuation." }, 500);
  });
  return routes;
}
