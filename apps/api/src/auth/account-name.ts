import { getColumnTable, getTableName, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { accounts } from "../db/schema";

export function accountName(accountId: PgColumn, fallback?: PgColumn) {
  const name = sql`(select member.display_name from ${accounts} member
    where member.id = ${sql.identifier(getTableName(getColumnTable(accountId)))}.${sql.identifier(accountId.name)})`;
  return fallback ? sql<string | null>`coalesce(${name}, ${fallback})` : sql<string | null>`${name}`;
}
