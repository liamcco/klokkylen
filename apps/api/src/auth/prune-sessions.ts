import { drizzle } from "drizzle-orm/postgres-js";
import { openDatabase } from "../db/connection";
import { pruneExpiredSessions } from "./sessions";

const client = openDatabase(process.env);
if (!client) throw new Error("Set DATABASE_URL to the Klokkylen database.");

try {
  const result = await pruneExpiredSessions(drizzle({ client }));
  console.log(JSON.stringify({ event: "expired-sessions-pruned", count: result.count }));
} catch {
  console.error(JSON.stringify({ event: "expired-sessions-prune-failed" }));
  process.exitCode = 1;
} finally {
  await client.end();
}
