import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import postgres from "postgres";
import { catalogueRoutes } from "./catalogue/routes";
import { klokkylen } from "./db/schema";
import { historyRoutes } from "./history/routes";
import { liquorRoutes } from "./liquor/routes";
import { shipmentRoutes } from "./shipments/routes";
import { stockCountRoutes } from "./stock-counts/routes";
import { valuationRoutes } from "./valuation/routes";

export function createApp(client?: ReturnType<typeof postgres>) {
  const db = client ? drizzle({ client }) : undefined;
  const app = new Hono().basePath("/api");
  app.route("/products", catalogueRoutes(db));
  app.route("/stock-counts", stockCountRoutes(db));
  app.route("/shipments", shipmentRoutes(db));
  app.route("/liquor", liquorRoutes(db));
  app.route("/valuation", valuationRoutes(db));
  app.route("/history", historyRoutes(db));

  app.get("/health", async (c) => {
    c.header("Cache-Control", "no-store");

    try {
      const result = await db?.execute<{ ready: boolean }>(sql`
        select exists (
          select 1 from information_schema.schemata where schema_name = ${klokkylen.schemaName}
        ) as ready
      `);
      if (result?.[0]?.ready) {
        return c.json({ status: "ready" }, 200);
      }
    } catch {
      // A failed database check has the same public response as a missing migration.
    }

    return c.json({ status: "unavailable" }, 503);
  });

  return app;
}

const databaseUrl = process.env.DATABASE_URL;
export default createApp(databaseUrl
  ? postgres(databaseUrl, { connect_timeout: 5, idle_timeout: 20, max: 2 })
  : undefined);
