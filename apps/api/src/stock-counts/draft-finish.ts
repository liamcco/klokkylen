import { and, eq, gt, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { needsZeroCheck, type StockCountDraftReview } from "@klokkylen/contracts/stock-counts";
import { stockCountDrafts, stockCounts, stockPurchaseAudit, stockPurchaseLines, stockPurchases } from "../db/schema";
import { withInventoryOperation, type InventoryOperation } from "../inventory/operations";
import { withInventoryTransaction, type InventoryTransaction } from "../inventory/transaction";
import { supersedePendingReports } from "../reports/reports";
import { activeDraft, draftContext, draftSnapshot, requireEditor, type DraftEditor } from "./draft";
import { draftUndoDeadline, restoreReportsAfterUndo } from "./draft-undo";
import { StockCountError } from "./errors";
import { stockForZeroCheck } from "./queries";
import { insertStockCount } from "./save";

type Draft = ReturnType<typeof activeDraft>;

async function reviewDraft(tx: InventoryTransaction, draft: Draft, now: Date, partial: boolean): Promise<StockCountDraftReview> {
  const counted = new Map(draft.items.flatMap((item) => item.countedAt ? [[item.productId, item.countedAt]] : []));
  const zeroCheck = partial ? [] : (await stockForZeroCheck(tx, now))
    .filter((drink) => !counted.has(drink.id) && needsZeroCheck(drink));
  if (!counted.size) return { revision: draft.revision, zeroCheck, purchaseProducts: [], purchaseToken: "" };

  const earliest = new Date([...counted.values()].sort()[0]!);
  const changedAt = sql<Date>`greatest(${stockPurchases.savedAt}, (
    select max(${stockPurchaseAudit.recordedAt}) from ${stockPurchaseAudit}
    where ${stockPurchaseAudit.stockPurchaseId} = ${stockPurchases.id}
  ))`;
  const purchases = await tx.selectDistinct({
    productId: stockPurchaseLines.productId,
    purchaseId: stockPurchases.id,
    revision: stockPurchases.revision,
    changedAt: changedAt.mapWith(stockPurchases.savedAt),
  }).from(stockPurchaseLines)
    .innerJoin(stockPurchases, eq(stockPurchases.id, stockPurchaseLines.stockPurchaseId))
    .where(and(inArray(stockPurchaseLines.productId, [...counted.keys()]), gt(changedAt, earliest)))
    .orderBy(stockPurchaseLines.productId, stockPurchases.id);
  const relevant = purchases.filter(({ productId, changedAt }) => changedAt.toISOString() > counted.get(productId)!);
  return {
    revision: draft.revision,
    zeroCheck,
    purchaseProducts: [...new Set(relevant.map(({ productId }) => productId))],
    purchaseToken: relevant.map(({ productId, purchaseId, revision }) => [productId, purchaseId, revision].join(":")).join(","),
  };
}

export function reviewStockCountDraft(db: PostgresJsDatabase, id: string, editor: DraftEditor, partial: boolean) {
  return withInventoryTransaction(db, async (tx) => {
    const { draft, now } = await draftContext(tx);
    const active = activeDraft(draft, id);
    requireEditor(active, now, editor);
    return reviewDraft(tx, active, now, partial);
  });
}

export function finishStockCountDraft(db: PostgresJsDatabase, id: string, editor: DraftEditor, {
  revision, partial, purchaseToken,
}: { revision: number; partial: boolean; purchaseToken: string }, operation?: InventoryOperation) {
  return withInventoryOperation(db, operation, async (tx) => {
    const { draft, now } = await draftContext(tx);
    const active = activeDraft(draft, id);
    requireEditor(active, now, editor);
    if (active.revision !== revision) throw new StockCountError("DRAFT_CHANGED", "The draft changed. Review it again.");
    const review = await reviewDraft(tx, active, now, partial);
    if (review.zeroCheck.length || review.purchaseToken !== purchaseToken) {
      throw new StockCountError("DRAFT_REVIEW_REQUIRED", "Review the uncounted drinks and recent purchases before saving.");
    }

    const items = active.items.flatMap(({ quantity, productId, note }) =>
      quantity === null ? [] : [{ quantity, productId, note }]);
    const count = await insertStockCount(tx, items, editor.accountId, now, now);
    await supersedePendingReports(tx, items.map(({ productId }) => productId), { countId: count.id });
    await tx.update(stockCountDrafts).set({ countId: count.id, editors: {} });
    return { id: count.id, countedAt: count.countedAt.toISOString(), savedAt: count.savedAt.toISOString(), accountId: count.accountId };
  });
}

export function undoStockCountDraft(db: PostgresJsDatabase, id: string) {
  return withInventoryTransaction(db, async (tx) => {
    const { draft, now } = await draftContext(tx);
    if (draft?.id !== id || !draft.countId || !await draftUndoDeadline(tx, draft.countId)) {
      throw new StockCountError("DRAFT_UNDO_UNAVAILABLE", "The finish can no longer be undone.");
    }
    await restoreReportsAfterUndo(tx, draft.countId);
    await tx.update(stockCounts).set({ withdrawnAt: now }).where(eq(stockCounts.id, draft.countId));
    const reopened = { ...draft, countId: null, openedAt: now, revision: draft.revision + 1 };
    await tx.update(stockCountDrafts).set({ countId: null, openedAt: now, revision: reopened.revision });
    return draftSnapshot(reopened, now);
  });
}
