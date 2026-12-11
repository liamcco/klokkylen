import { asc, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Supplier, SupplierChoice } from "@klokkylen/contracts/suppliers";
import { suppliers } from "../db/schema";
import { RequestError } from "../http-input";
import type { InventoryTransaction } from "../inventory/transaction";

export async function listSuppliers(db: PostgresJsDatabase): Promise<Supplier[]> {
  return db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers)
    .orderBy(sql`lower(${suppliers.name})`, asc(suppliers.id));
}

/**
 * Finds the chosen supplier, adding a new one when only a name is given. A name that matches an existing
 * supplier ignoring case reuses it. Call it inside the inventory transaction, which serialises concurrent adds.
 */
export async function resolveSupplier(tx: InventoryTransaction, choice: SupplierChoice | null): Promise<string | null> {
  if (!choice) return null;
  if ("id" in choice) {
    const [found] = await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, choice.id));
    if (!found) throw new RequestError("Supplier not found.", 404);
    return found.id;
  }
  const [existing] = await tx.select({ id: suppliers.id }).from(suppliers)
    .where(eq(sql`lower(${suppliers.name})`, choice.name.toLowerCase()));
  if (existing) return existing.id;
  const [added] = await tx.insert(suppliers).values({ name: choice.name }).returning({ id: suppliers.id });
  if (!added) throw new Error("The supplier insert returned no row.");
  return added.id;
}
