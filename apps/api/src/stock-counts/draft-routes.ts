import { stockCountDraftPaths as paths, type StockCountDraftEdit } from "@klokkylen/contracts/stock-counts";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Hono } from "hono";
import type { ViewerEnv } from "../auth/viewer";
import { RequestError, readBody, readText, recordId } from "../http-input";
import { inventoryOperation } from "../inventory/operations";
import { discardStockCountDraft, draftContext, draftSnapshot, editStockCountDraft, joinStockCountDraft } from "./draft";

import { finishStockCountDraft, reviewStockCountDraft, undoStockCountDraft } from "./draft-finish";
import { draftUndoDeadline } from "./draft-undo";
import { readObservation } from "./input";

function uuid(value: unknown) {
  if (typeof value !== "string") throw new RequestError("Enter a valid identifier.");
  return recordId(value);
}

function revision(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new RequestError("Enter a valid draft revision.");
  }
  return value;
}

function readEdit(body: Record<string, unknown>): StockCountDraftEdit {
  if (body.action === "add") return { action: "add" };
  if (body.action === "remove") return { action: "remove", revision: revision(body.revision) };
  if (body.action !== "update") throw new RequestError("Choose how to edit the drink.");
  const { note } = body;
  const observation = body.quantity === null
    ? { quantity: null, note: note == null || note === "" ? null : readText(note, "Note", 1000) }
    : readObservation(body);
  return { action: "update", revision: body.revision === null ? null : revision(body.revision), ...observation };
}

export function mountStockCountDraftRoutes(routes: Hono<ViewerEnv>, db: PostgresJsDatabase) {
  routes.get(paths.base, async (c) => {
    const { draft, now } = await draftContext(db);
    const undoUntil = draft?.countId ? await draftUndoDeadline(db, draft.countId) : null;
    return c.json(draft ? draftSnapshot(draft, now, undefined, undoUntil) : null);
  });

  routes.post(paths.base, async (c) => {
    const { editorId } = await readBody(c);
    return c.json(await joinStockCountDraft(db, { ...c.get("viewer"), id: uuid(editorId) }));
  });

  routes.post(paths.join, async (c) => {
    const { editorId } = await readBody(c);
    return c.json(await joinStockCountDraft(db, { ...c.get("viewer"), id: uuid(editorId) }, uuid(c.req.param("draftId"))));
  });

  routes.post(paths.item, async (c) => {
    const body = await readBody(c);
    const editor = { ...c.get("viewer"), id: uuid(body.editorId) };
    return c.json(await editStockCountDraft(db, uuid(c.req.param("draftId")), editor, uuid(c.req.param("productId")), readEdit(body)));
  });

  routes.post(paths.review, async (c) => {
    const body = await readBody(c);
    const editor = { ...c.get("viewer"), id: uuid(body.editorId) };
    return c.json(await reviewStockCountDraft(db, uuid(c.req.param("draftId")), editor, body.partial === true));
  });

  routes.post(paths.finish, async (c) => {
    const body = await readBody(c);
    if (typeof body.partial !== "boolean" || (body.purchaseToken !== undefined && typeof body.purchaseToken !== "string")) {
      throw new RequestError("Choose how to finish the stock count.");
    }
    const editor = { ...c.get("viewer"), id: uuid(body.editorId) };
    const draftId = uuid(c.req.param("draftId"));
    const details = { revision: revision(body.revision), partial: body.partial, purchaseToken: body.purchaseToken ?? "" };
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), editor.accountId, "stock-count-draft-finish", {
      draftId, editorId: editor.id, ...details,
    });
    return c.json(await finishStockCountDraft(db, draftId, editor, details, operation), 201);
  });

  routes.post(paths.undo, async (c) => c.json(await undoStockCountDraft(db, uuid(c.req.param("draftId")))));

  routes.delete(paths.draft, async (c) => {
    await discardStockCountDraft(db, uuid(c.req.param("draftId")));
    return c.json(null);
  });
}
