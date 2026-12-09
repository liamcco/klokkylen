import { and, eq, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { isOutsideCorrectionWindow } from "@klokkylen/contracts/corrections";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { canPant, defaultCanPantMinor, stockPurchaseUnits } from "@klokkylen/contracts/stock-purchases";
import { catalogueChanges, products, stockPurchaseAudit, stockPurchases } from "../db/schema";
import { lockInventory } from "../inventory/lock";
import { supersedePendingReports, pendingReportStock } from "../reports/reports";
import { StockPurchaseError } from "./errors";
import { lineDetails, saveLines, type StockPurchaseLineDraft } from "./lines";
import { readLines, snapshotInventory } from "./queries";
import { serializeReceipt, type StoredReceipt } from "./storage";

export type StockPurchaseDraft = {
  arrivedAt: Date;
  receiptTotalMinor: number | null;
  receiptNote: string | null;
  lines: StockPurchaseLineDraft[];
};

export function saveStockPurchase(
  db: PostgresJsDatabase,
  { lines: submitted, ...header }: StockPurchaseDraft,
  accountId: string | null,
  correction?: { id: string; reason: string; revision?: number },
) {
  const id = correction?.id;
  const reason = correction?.reason ?? "Stock purchase entered";

  return db.transaction(async (tx) => {
    await lockInventory(tx);

    const previousLines = id ? await readLines(tx, id) : [];
    const productIds = [...new Set([...submitted, ...previousLines].map((line) => line.productId))];
    const registered = await tx.select({ id: products.id, kind: products.kind, container: products.container })
      .from(products).where(inArray(products.id, productIds));
    if (registered.length !== productIds.length) throw new StockPurchaseError("Choose a registered product for each line.");

    const byId = new Map(registered.map((product) => [product.id, product]));
    const previousById = new Map(previousLines.map((line) => [line.id, line]));
    const lines = submitted.map(({ keepRecordedPant, pantPerCanMinor, purchasePriceMinor: _purchasePriceMinor, ...line }) => {
      if (keepRecordedPant) {
        const previous = line.id ? previousById.get(line.id) : undefined;
        if (pantPerCanMinor !== null || !previous || previous.productId !== line.productId ||
          stockPurchaseUnits(previous) !== stockPurchaseUnits(line)) {
          throw new StockPurchaseError("Läs in kvittot igen för att behålla den sparade panten.");
        }
        return { ...line, pantMinor: previous.pantMinor };
      }
      const isCan = byId.get(line.productId)?.container === "can";
      if (!isCan && pantPerCanMinor !== null) throw new StockPurchaseError("Pant applies only to cans.");
      const pantMinor = isCan ? canPant(line, pantPerCanMinor ?? defaultCanPantMinor) : null;
      if (pantMinor !== null && pantMinor > maxStockQuantity) throw new StockPurchaseError("The pant amount on a line is too large.");
      return { ...line, pantMinor };
    });

    let previousReceipt: StoredReceipt | null = null;
    let revision = 1;
    if (id) {
      const [previous] = await tx.select().from(stockPurchases).where(eq(stockPurchases.id, id));
      if (!previous) throw new StockPurchaseError("Stock purchase not found.", 404);
      const now = Date.now();
      if (isOutsideCorrectionWindow(previous.arrivedAt, now)) {
        throw new StockPurchaseError("Stock purchases older than 30 days are read-only.", 409);
      }
      if (isOutsideCorrectionWindow(header.arrivedAt, now)) {
        throw new StockPurchaseError("Choose an arrival time within the last 30 days for this correction.", 409);
      }
      if (correction?.revision !== previous.revision) throw new StockPurchaseError("This stock purchase changed. Reload it and try again.", 409);
      previousReceipt = serializeReceipt(previous, previousLines.map((line) => ({ ...lineDetails(line), id: line.id })));
      revision = previous.revision + 1;
      const sameLineOrder = lines.every((line, position) => line.id === undefined || line.id === previousLines[position]?.id);
      const previousFacts = serializeReceipt(previous, previousLines.map(lineDetails));
      if (sameLineOrder && JSON.stringify(previousFacts) === JSON.stringify(serializeReceipt({ ...previous, ...header }, lines.map(lineDetails)))) {
        throw new StockPurchaseError("Change at least one stock purchase field.");
      }
    }

    const from = previousReceipt && new Date(previousReceipt.arrivedAt) < header.arrivedAt
      ? new Date(previousReceipt.arrivedAt) : header.arrivedAt;
    const previousInventory = await snapshotInventory(tx, productIds, from);
    const reportsBefore = await pendingReportStock(tx, productIds);
    const [stockPurchase] = id
      ? await tx.update(stockPurchases).set({ ...header, revision }).where(eq(stockPurchases.id, id)).returning()
      : await tx.insert(stockPurchases).values({ ...header, returnedPantMinor: 0, accountId }).returning();
    if (!stockPurchase) throw new Error("Stock purchase save returned no record.");

    await saveLines(tx, stockPurchase, previousLines, lines, byId, reason, accountId);
    if (reportsBefore.length) {
      const before = new Map(reportsBefore.map(({ id, quantity }) => [id, quantity]));
      const after = await pendingReportStock(tx, [...before.keys()]);
      await supersedePendingReports(tx, after.filter(({ id, quantity }) => quantity > before.get(id)!).map(({ id }) => id), { stockPurchaseId: stockPurchase.id });
    }
    const prices = new Map<string, number>();
    for (const { productId, purchasePriceMinor } of submitted) {
      if (purchasePriceMinor !== undefined && purchasePriceMinor > 0) prices.set(productId, purchasePriceMinor);
    }
    for (const [productId, purchasePriceMinor] of prices) {
      const [changed] = await tx.update(products).set({ purchasePriceMinor }).where(and(
        eq(products.id, productId),
        sql`${products.purchasePriceMinor} is distinct from ${purchasePriceMinor}`,
      )).returning({ id: products.id });
      if (changed) await tx.insert(catalogueChanges).values({ productId, action: "purchase-price", accountId });
    }
    await tx.insert(stockPurchaseAudit).values({ stockPurchaseId: stockPurchase.id, revision, previousReceipt, previousInventory, reason, accountId });
    return { id: stockPurchase.id };
  });
}
