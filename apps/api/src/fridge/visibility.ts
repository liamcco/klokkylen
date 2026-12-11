import { and, eq, sql } from "drizzle-orm";
import { products } from "../db/schema";
import { currentBalance } from "../ledger";

export const visibleFridgeDrink = and(eq(products.kind, "unit"), sql`(${products.active} or ${currentBalance(products.id)} > 0)`);
