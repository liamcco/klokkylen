import { and, asc, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { stockAvailability, type FridgeDrink } from "@klokkylen/contracts/catalogue";
import { cataloguePriceAt } from "../catalogue/pricing";
import { catalogueTags } from "../catalogue/queries";
import { productBarcodes, products } from "../db/schema";
import { drinkHeartFields } from "../hearts/hearts";
import { currentBalance } from "../ledger";
import { hasPendingReport } from "../reports/reports";
import { visibleFridgeDrink } from "./visibility";

export async function readFridgeDrinks(db: PostgresJsDatabase, accountId: string | null, barcode?: string): Promise<FridgeDrink[]> {
  const barcodeMatch = barcode === undefined ? undefined : eq(products.id, db
    .select({ productId: productBarcodes.productId })
    .from(productBarcodes)
    .where(eq(productBarcodes.barcode, barcode)));
  const drinks = await db.select({
    id: products.id,
    name: products.name,
    description: products.description,
    productUrl: products.productUrl,
    shelf: sql<FridgeDrink["shelf"]>`${products.shelf}`,
    container: sql<FridgeDrink["container"]>`${products.container}`,
    volumeMl: products.volumeMl,
    alcoholByVolume: products.alcoholByVolume,
    imageUrl: products.imageUrl,
    tags: catalogueTags,
    currentPriceMinor: cataloguePriceAt(new Date()),
    balance: currentBalance(products.id),
    reportedEmpty: hasPendingReport,
    ...drinkHeartFields(accountId),
  }).from(products)
    .where(and(visibleFridgeDrink, barcodeMatch))
    .orderBy(asc(sql`${hasPendingReport} or ${currentBalance(products.id)} <= 0`), asc(sql`lower(${products.name})`), asc(products.id));
  return drinks.map(({ balance, ...drink }) => ({
    ...drink,
    availability: stockAvailability(drink.reportedEmpty ? 0 : balance),
  }));
}
