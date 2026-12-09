import { and, eq, sql } from "drizzle-orm";
import { products } from "../db/schema";
import { currentStock } from "../inventory/stock";

export const visibleFridgeDrink = and(eq(products.kind, "unit"), sql`(${products.active} or ${currentStock} > 0)`);
