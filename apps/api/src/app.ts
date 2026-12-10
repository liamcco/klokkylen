import { stockCountPaths } from "@klokkylen/contracts/stock-counts";
import { recordPaths } from "@klokkylen/contracts/ledger";
import { suppliersPath } from "@klokkylen/contracts/suppliers";
import { stockPurchasePaths } from "@klokkylen/contracts/stock-purchases";
import { writeOffPaths } from "@klokkylen/contracts/write-offs";

import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type postgres from "postgres";
import { catalogueRoutes } from "./catalogue/routes";
import { klokkylen } from "./db/schema";
import { fridgeRoutes } from "./fridge/routes";
import { historyRoutes } from "./history/routes";
import { liquorRoutes } from "./liquor/routes";
import { recordRoutes } from "./records/routes";
import { reportRoutes } from "./reports/routes";
import { stockPurchaseRoutes } from "./stock-purchases/routes";
import { supplierRoutes } from "./suppliers/routes";
import { stockCountRoutes } from "./stock-counts/routes";
import { valuationRoutes } from "./valuation/routes";
import { shoppingListRoutes } from "./shopping-list/routes";
import { wishRoutes } from "./wishes/routes";
import { writeOffRoutes } from "./write-offs/routes";
import { createAccess } from "./auth";
import { requireAccess, type ResolveViewer, type ViewerEnv } from "./auth/viewer";
import { openDatabase } from "./db/connection";
import { observeRequests, signal, type Observe } from "./telemetry";

export type AppOptions = {
  resolveViewer: ResolveViewer;
  /** Sign-in, renewal, session and sign-out routes. They don't require a session. */
  authRoutes?: Hono;
  observe?: Observe;
};

export function createApp(client: ReturnType<typeof postgres> | undefined, { resolveViewer, authRoutes, observe }: AppOptions) {
  const db = client ? drizzle({ client }) : undefined;
  const app = new Hono<ViewerEnv>().basePath("/api");
  if (observe) app.use("*", observeRequests(observe));
  app.onError((_error, c) => c.json({ error: "The request could not be completed." }, 500));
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
  app.route("/shopping-list", shoppingListRoutes(db));
  app.route(stockPurchasePaths.base, stockPurchaseRoutes(db));
  app.route(recordPaths.base, recordRoutes(db));
  app.route(writeOffPaths.waste, writeOffRoutes(db, "waste"));
  app.route(writeOffPaths.representation, writeOffRoutes(db, "representation"));
  app.route(suppliersPath, supplierRoutes(db));
  app.route("/liquor", liquorRoutes(db));
  app.route("/valuation", valuationRoutes(db));
  app.route("/history", historyRoutes(db));

  app.get("/health", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!db) {
      signal("database-unconfigured");
      return c.json({ status: "unavailable" }, 503);
    }

    try {
      const result = await db.execute<{ ready: boolean }>(sql`
        select exists (
          select 1 from information_schema.schemata where schema_name = ${klokkylen.schemaName}
        ) as ready
      `);
      if (result[0]?.ready) {
        signal("database-ready");
        return c.json({ status: "ready" }, 200);
      }
      signal("database-schema-missing");
    } catch {
      signal("database-query-failed");
    }

    return c.json({ status: "unavailable" }, 503);
  });

  return app;
}

const client = openDatabase(process.env);
export default createApp(client, {
  ...createAccess(client, process.env),
  observe: (event) => console.log(JSON.stringify(event)),
});
