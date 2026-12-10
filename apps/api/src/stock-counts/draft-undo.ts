import { and, eq, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { emptyReports, stockCountDrafts, stockCounts } from "../db/schema";
import type { InventoryTransaction } from "../inventory/transaction";

export async function draftUndoDeadline(db: PostgresJsDatabase, countId: string) {
  const [count] = await db.select({ savedAt: stockCounts.savedAt }).from(stockCounts)
    .innerJoin(stockCountDrafts, eq(stockCountDrafts.countId, stockCounts.id))
    .where(and(
      eq(stockCounts.id, countId),
      isNull(stockCounts.withdrawnAt),
      sql`clock_timestamp() < ${stockCounts.savedAt} + interval '2 minutes'`,
      // Only records for the counted drinks build on this observation.
      sql`not exists (
        select 1 from klokkylen.stock_count_items counted
        join klokkylen.stock_count_items later_item on later_item.product_id = counted.product_id
        join klokkylen.stock_counts newer on newer.id = later_item.count_id
        where counted.count_id = ${stockCounts.id} and newer.withdrawn_at is null
          and (newer.counted_at, newer.saved_at, newer.id) > (${stockCounts.countedAt}, ${stockCounts.savedAt}, ${stockCounts.id})
      )`,
      sql`not exists (
        select 1 from klokkylen.stock_count_items counted
        join klokkylen.record_lines line on line.product_id = counted.product_id
        join klokkylen.records purchase on purchase.id = line.record_id and purchase.kind = 'stock-purchase'
        where counted.count_id = ${stockCounts.id} and purchase.effective_at > ${stockCounts.countedAt}
      )`,
    ));
  return count ? new Date(count.savedAt.valueOf() + 120_000).toISOString() : null;
}

export function restoreReportsAfterUndo(tx: InventoryTransaction, countId: string) {
  return tx.update(emptyReports).set({ supersededAt: null, supersededByCountId: null })
    .where(and(
      eq(emptyReports.supersededByCountId, countId),
      sql`not exists (
        select 1 from klokkylen.empty_reports newer
        where newer.product_id = ${emptyReports.productId}
          and (newer.reported_at, newer.id) > (${emptyReports.reportedAt}, ${emptyReports.id})
      )`,
    ));
}
