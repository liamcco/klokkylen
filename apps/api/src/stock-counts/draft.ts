import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { StockCountDraft, StockCountDraftEdit, StockCountDraftItem } from "@klokkylen/contracts/stock-counts";
import { products, stockCountDrafts } from "../db/schema";
import type { Viewer } from "../auth/viewer";
import { withInventoryTransaction } from "../inventory/transaction";
import { draftUndoDeadline } from "./draft-undo";
import { StockCountError } from "./errors";

type Draft = typeof stockCountDrafts.$inferSelect;
export type DraftEditor = { id: string; accountId: Viewer["accountId"]; name: Viewer["name"] };

const joinWindow = 60 * 60_000;
const reconnectWindow = 2 * 60_000;

export async function draftContext(db: PostgresJsDatabase) {
  const [draft] = await db.select().from(stockCountDrafts);
  const [clock] = await db.execute<{ milliseconds: number }>(sql`select floor(extract(epoch from clock_timestamp()) * 1000)::float8 as milliseconds`);
  if (!clock) throw new Error("Could not read the inventory clock.");
  return { draft, now: new Date(clock.milliseconds) };
}

function activeEditors(draft: Draft, now: Date) {
  return Object.fromEntries(Object.entries(draft.editors).filter(([, { seenAt }]) => now.valueOf() - seenAt < reconnectWindow));
}

function canEdit(draft: Draft, now: Date, editor?: DraftEditor) {
  if (now.valueOf() - draft.openedAt.valueOf() < joinWindow) return true;
  if (!editor) return false;
  return activeEditors(draft, now)[editor.id]?.accountId === editor.accountId;
}

export function activeDraft(draft: Draft | undefined, id: string) {
  if (!draft || draft.id !== id) throw new StockCountError("DRAFT_CLOSED", "The stock count draft was removed or replaced.");
  if (draft.countId) throw new StockCountError("DRAFT_CLOSED", "The stock count has already been saved.");
  return draft;
}

export function requireEditor(draft: Draft, now: Date, editor: DraftEditor) {
  if (!canEdit(draft, now, editor)) throw new StockCountError("DRAFT_EXPIRED", "The stock count draft has expired.");
}

export function draftSnapshot(draft: Draft, now: Date, editor?: DraftEditor, undoUntil: string | null = null): StockCountDraft {
  const identity = { id: draft.id, openedAt: draft.openedAt.toISOString() };
  if (draft.countId) return { ...identity, state: "finished", countId: draft.countId, undoUntil };
  if (!canEdit(draft, now, editor)) {
    return { ...identity, state: "expired", activeEditors: Object.keys(activeEditors(draft, now)).length };
  }
  return { ...identity, state: "active", revision: draft.revision, items: draft.items };
}

export async function joinStockCountDraft(db: PostgresJsDatabase, editor: DraftEditor, id?: string) {
  return withInventoryTransaction(db, async (tx) => {
    const { draft, now } = await draftContext(tx);
    if (id && draft?.id !== id) activeDraft(draft, id);
    if (draft?.countId) {
      const undoUntil = await draftUndoDeadline(tx, draft.countId);
      if (id || undoUntil) return draftSnapshot(draft, now, editor, undoUntil);
      await tx.delete(stockCountDrafts);
    }
    if (draft && !draft.countId) {
      if (!canEdit(draft, now, editor)) return draftSnapshot(draft, now, editor);
      const editors = { ...activeEditors(draft, now), [editor.id]: { accountId: editor.accountId, seenAt: now.valueOf() } };
      await tx.update(stockCountDrafts).set({ editors });
      return draftSnapshot({ ...draft, editors }, now, editor);
    }
    const [created] = await tx.insert(stockCountDrafts).values({
      openedAt: now, editors: { [editor.id]: { accountId: editor.accountId, seenAt: now.valueOf() } },
    }).returning();
    if (!created) throw new Error("Could not start the stock count draft.");
    return draftSnapshot(created, now, editor);
  });
}

export function discardStockCountDraft(db: PostgresJsDatabase, id: string) {
  return withInventoryTransaction(db, async (tx) => {
    const { draft } = await draftContext(tx);
    activeDraft(draft, id);
    await tx.delete(stockCountDrafts);
  });
}

export function editStockCountDraft(db: PostgresJsDatabase, id: string, editor: DraftEditor, productId: string, edit: StockCountDraftEdit) {
  return withInventoryTransaction(db, async (tx) => {
    const context = await draftContext(tx);
    const { now } = context;
    const draft = activeDraft(context.draft, id);
    requireEditor(draft, now, editor);
    const previous = draft.items.find((row) => row.productId === productId);
    if (edit.action === "add" && previous) return draftSnapshot(draft, now, editor);
    if (edit.action !== "add" && (previous?.revision ?? null) !== edit.revision) {
      throw new StockCountError("DRAFT_CHANGED", "The drink changed while you were editing it.");
    }
    if (!previous) {
      const [product] = await tx.select({ id: products.id }).from(products)
        .where(and(eq(products.id, productId), eq(products.kind, "unit")));
      if (!product) throw new StockCountError("NOT_FOUND", "Choose a registered drink sold by the can or bottle.");
    }

    const revision = draft.revision + 1;
    const items = [...draft.items];
    if (edit.action === "remove") {
      items.splice(items.findIndex((row) => row.productId === productId), 1);
    } else {
      const quantity = edit.action === "add" ? null : edit.quantity;
      const changedAt = now.toISOString();
      const observationChanged = quantity !== previous?.quantity;
      const row: StockCountDraftItem = {
        productId, quantity, note: edit.action === "add" ? null : edit.note,
        revision, changedBy: editor.name, changedAt,
        countedAt: quantity === null ? null : observationChanged ? changedAt : previous?.countedAt ?? changedAt,
        countedBy: quantity === null ? null : observationChanged ? editor.name : previous?.countedBy ?? null,
      };
      if (previous) items[items.indexOf(previous)] = row;
      else items.push(row);
    }
    const editors = { ...activeEditors(draft, now), [editor.id]: { accountId: editor.accountId, seenAt: now.valueOf() } };
    await tx.update(stockCountDrafts).set({ items, revision, editors });
    return draftSnapshot({ ...draft, items, revision, editors }, now, editor);
  });
}
