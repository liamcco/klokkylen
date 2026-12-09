import { sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

export function auditActorName(snapshot: PgColumn, legacy?: PgColumn) {
  return legacy ? sql<string | null>`coalesce(${legacy}, ${snapshot})` : sql<string | null>`${snapshot}`;
}
