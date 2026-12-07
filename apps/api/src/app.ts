import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import postgres from "postgres";
import { klokkylen } from "./db/schema";

const databaseUrl = process.env.DATABASE_URL;
const db = databaseUrl
  ? drizzle({ client: postgres(databaseUrl, { connect_timeout: 5, idle_timeout: 20, max: 2 }) })
  : undefined;

const app = new Hono().basePath("/api");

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

export default app;
