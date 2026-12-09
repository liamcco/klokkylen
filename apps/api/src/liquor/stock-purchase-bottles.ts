import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { stockPurchaseUnits } from "@klokkylen/contracts/stock-purchases";
import { liquorBottles, stockPurchaseLines } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";
import { StockPurchaseError } from "../stock-purchases/errors";
import { updateBottle } from "./bottles";

export async function reconcileStockPurchaseBottles(
  db: InventoryTransaction,
  line: typeof stockPurchaseLines.$inferSelect,
  arrivedAt: Date,
  reason: string,
  accountId: string | null,
  quantity = stockPurchaseUnits(line),
) {
  const current = await db.select().from(liquorBottles)
    .where(and(eq(liquorBottles.stockPurchaseLineId, line.id), isNull(liquorBottles.removedAt)))
    .orderBy(asc(liquorBottles.revision), asc(liquorBottles.id));
  const reduction = Math.max(0, current.length - quantity);
  const removable = current.filter((bottle) => !bottle.openedAt && !bottle.emptiedAt);
  if (removable.length < reduction) {
    throw new StockPurchaseError("This correction removes bottles with activity. Resolve the opening or emptying in Liquor before removing them.", 409);
  }
  const removed = removable.slice(0, reduction);
  const removedIds = new Set(removed.map(({ id }) => id));
  const kept = current.filter(({ id }) => !removedIds.has(id));
  if (kept.some((bottle) => (bottle.openedAt && bottle.openedAt < arrivedAt) || (bottle.emptiedAt && bottle.emptiedAt < arrivedAt))) {
    throw new StockPurchaseError("The corrected arrival is after a bottle was opened or emptied. Resolve that activity in Liquor first.", 409);
  }

  const untouched = removed.filter(({ revision }) => revision === 0).map(({ id }) => id);
  if (untouched.length) await db.delete(liquorBottles).where(inArray(liquorBottles.id, untouched));
  for (const bottle of removed) {
    if (bottle.revision > 0) await updateBottle(db, bottle, { removedAt: new Date() }, "remove", accountId, reason);
  }
  if (!quantity) return;

  const unitCost = sql`${line.netAmountMinor}::numeric / ${quantity}::numeric`;
  if (kept.length) {
    await db.update(liquorBottles).set({ arrivedAt, costMinor: unitCost }).where(inArray(liquorBottles.id, kept.map(({ id }) => id)));
  }
  const added = quantity - kept.length;
  if (added > 0) {
    await db.execute(sql`
      insert into ${liquorBottles} (product_id, stock_purchase_id, stock_purchase_line_id, arrived_at, cost_minor, account_id, origin)
      select ${line.productId}, ${line.stockPurchaseId}, ${line.id}, ${arrivedAt.toISOString()}, ${unitCost}, ${accountId}::uuid, 'stock-purchase'
      from generate_series(1, ${added}::integer)
    `);
  }
}
