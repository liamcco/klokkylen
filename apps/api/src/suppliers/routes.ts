import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import type { ViewerEnv } from "../auth/viewer";
import { listSuppliers } from "./suppliers";

export function supplierRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json({ code: "SUPPLIERS_UNAVAILABLE", error: "Stock database is unavailable." }, 503));
  routes.get("/", async (c) => c.json(await listSuppliers(db)));
  return routes;
}
