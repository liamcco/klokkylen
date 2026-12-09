import { stockCountPaths } from "@klokkylen/contracts/stock-counts";

import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import postgres from "postgres";
import { catalogueRoutes } from "./catalogue/routes";
import { klokkylen } from "./db/schema";
import { fridgeRoutes } from "./fridge/routes";
import { historyRoutes } from "./history/routes";
import { liquorRoutes } from "./liquor/routes";
import { reportRoutes } from "./reports/routes";
import { stockPurchaseRoutes } from "./stock-purchases/routes";
import { stockCountRoutes } from "./stock-counts/routes";
import { valuationRoutes } from "./valuation/routes";
import { wishRoutes } from "./wishes/routes";
import { createAccess } from "./auth";
import { requireAccess, type ResolveViewer, type ViewerEnv } from "./auth/viewer";

export type AppOptions = {
  resolveViewer: ResolveViewer;
  /** Sign-in, renewal, session and sign-out routes. They don't require a session. */
  authRoutes?: Hono;
};

export function createApp(client: ReturnType<typeof postgres> | undefined, { resolveViewer, authRoutes }: AppOptions) {
  const db = client ? drizzle({ client }) : undefined;
  const app = new Hono<ViewerEnv>().basePath("/api");
  if (authRoutes) app.route("/auth", authRoutes);

  // Fridge interactions and wish submissions are available to members. Inventory management requires admin access.
  app.use("*", requireAccess(resolveViewer, {
    publicPaths: ["/api/auth/*", "/api/health"],
    memberPaths: ["/api/products/fridge", "/api/products/fridge/*", "/api/wishes/submit"],
  }));

  app.route("/products", fridgeRoutes(db));
  app.route("/products", catalogueRoutes(db));
  app.route(stockCountPaths.base, stockCountRoutes(db));
  app.route("/reports", reportRoutes(db));
  app.route("/wishes", wishRoutes(db));
  app.route("/stock-purchases", stockPurchaseRoutes(db));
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
const client = databaseUrl ? postgres(databaseUrl, { connect_timeout: 5, idle_timeout: 20, max: 2 }) : undefined;
export default createApp(client, createAccess(client, process.env));
