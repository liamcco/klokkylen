import { eq, sql } from "drizzle-orm";
import type { ProductDetails } from "@klokkylen/contracts/catalogue";
import { maxLiquorBottlesPerEntry } from "@klokkylen/contracts/liquor";
import { isStockPurchaseProduct, stockPurchaseUnits } from "@klokkylen/contracts/stock-purchases";
import { stockPurchaseLines, stockPurchases } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";
import { reconcileStockPurchaseBottles } from "../liquor/stock-purchase-bottles";
import { StockPurchaseError } from "./errors";

type SavedLine = typeof stockPurchaseLines.$inferSelect;
type IncomingLine = {
  id?: string | null;
  productId: string;
  quantity: number;
  unitsPerPack: number | null;
  netAmountMinor: number;
  pantMinor: number | null;
  note: string | null;
};

export type StockPurchaseLineDraft = Omit<IncomingLine, "pantMinor"> & {
  keepRecordedPant: boolean;
  pantPerCanMinor: number | null;
  purchasePriceMinor?: number;
};

export function lineDetails({ productId, quantity, unitsPerPack, netAmountMinor, pantMinor, note }: SavedLine | IncomingLine) {
  return { productId, quantity, unitsPerPack, netAmountMinor, pantMinor, note };
}

function matchLines(previous: SavedLine[], lines: IncomingLine[], liquorIds: Set<string>) {
  const available = new Map(previous.map((line) => [line.id, line]));
  const matched = lines.map(({ id }) => {
    if (!id) return undefined;
    const line = available.get(id);
    if (!line) throw new StockPurchaseError("Choose each existing receipt line at most once.");
    available.delete(id);
    return line;
  });

  for (const productId of liquorIds) {
    const idless = lines.filter((line) => line.id === undefined && line.productId === productId);
    const candidates = [...available.values()].filter((line) => line.productId === productId);
    if (!idless.length || !candidates.length || (idless.length === 1 && candidates.length === 1)) continue;
    const facts = (rows: (SavedLine | IncomingLine)[]) => rows.map((line) => JSON.stringify(lineDetails(line))).sort();
    if (JSON.stringify(facts(idless)) !== JSON.stringify(facts(candidates))) {
      throw new StockPurchaseError("Reload the stock purchase before correcting duplicate liquor lines.", 409);
    }
  }

  // Older clients omit line IDs. Match unchanged receipt facts before matching other lines of the same product.
  for (const exact of [true, false]) {
    lines.forEach((line, position) => {
      if (line.id !== undefined || matched[position]) return;
      const match = [...available.values()].find((candidate) => candidate.productId === line.productId &&
        (!exact || JSON.stringify(lineDetails(candidate)) === JSON.stringify(lineDetails(line))));
      if (!match) return;
      available.delete(match.id);
      matched[position] = match;
    });
  }
  return matched.map((line, position) => line?.productId === lines[position]?.productId ? line : undefined);
}

export async function saveLines(
  db: InventoryTransaction,
  stockPurchase: typeof stockPurchases.$inferSelect,
  previous: SavedLine[],
  lines: IncomingLine[],
  products: Map<string, Pick<ProductDetails, "kind" | "container">>,
  reason: string,
  accountId: string | null,
) {
  const isLiquor = (line: { productId: string }) => products.get(line.productId)?.kind === "liquor";
  const liquorUnits = lines.filter(isLiquor).reduce((count, line) => count + stockPurchaseUnits(line), 0);
  const previousLiquorUnits = previous.filter(isLiquor).reduce((count, line) => count + stockPurchaseUnits(line), 0);
  if (liquorUnits > Math.max(maxLiquorBottlesPerEntry, previousLiquorUnits)) {
    throw new StockPurchaseError(`A stock purchase can contain up to ${maxLiquorBottlesPerEntry} liquor bottles.`);
  }

  const matched = matchLines(previous, lines, new Set(lines.filter(isLiquor).map(({ productId }) => productId)));
  if (lines.some((line, position) => !matched[position] && !isStockPurchaseProduct(products.get(line.productId)!))) {
    throw new StockPurchaseError("Välj en registrerad burk eller spritprodukt för varje ny kvittorad.");
  }
  const retainedIds = new Set(matched.map((line) => line?.id));
  for (const line of previous) {
    if (retainedIds.has(line.id)) continue;
    if (isLiquor(line)) await reconcileStockPurchaseBottles(db, line, stockPurchase.arrivedAt, reason, accountId, 0);
    await db.delete(stockPurchaseLines).where(eq(stockPurchaseLines.id, line.id));
  }
  // Move retained lines out of the submitted positions while applying reorders.
  if (previous.length) {
    const offset = Math.max(lines.length, previous.at(-1)!.position + 1);
    await db.update(stockPurchaseLines).set({ position: sql`${stockPurchaseLines.position} + ${offset}` })
      .where(eq(stockPurchaseLines.stockPurchaseId, stockPurchase.id));
  }

  for (const [position, line] of lines.entries()) {
    const values = { ...lineDetails(line), stockPurchaseId: stockPurchase.id, position };
    const existing = matched[position];
    const [saved] = existing
      ? await db.update(stockPurchaseLines).set(values).where(eq(stockPurchaseLines.id, existing.id)).returning()
      : await db.insert(stockPurchaseLines).values(values).returning();
    if (!saved) throw new Error("Receipt line save returned no record.");
    if (isLiquor(saved)) await reconcileStockPurchaseBottles(db, saved, stockPurchase.arrivedAt, reason, accountId);
  }
}
