import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { StockCountDraft, StockCountDraftEdit, StockCountDraftItem } from "@klokkylen/contracts/stock-counts";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { ApiError } from "~/shared/api";
import { wholeNumber } from "~/shared/form-validation";
import { editStockCountDraft, stockCountDraftQuery, stockCountEditorQuery } from "./api";

type Pending = {
  revision: number | null;
  quantity: string;
  note: string;
  conflict?: boolean;
};

function setOrRemove<Value>(current: Record<string, Value>, key: string, value?: Value) {
  const updated = { ...current };
  if (value === undefined) delete updated[key];
  else updated[key] = value;
  return updated;
}

export function useCountDraft(id: string, editorId: string, onWrite: (previous: number, next: number) => void) {
  const queryClient = useQueryClient();
  const query = stockCountEditorQuery(id, editorId);
  const draft = useQuery(query);
  const pendingRef = useRef<Record<string, Pending>>({});
  const [pending, setPending] = useState(pendingRef.current);
  const writes = useRef(new Map<string, Promise<void>>());

  function local(productId: string, value?: Pending) {
    pendingRef.current = setOrRemove(pendingRef.current, productId, value);
    setPending(pendingRef.current);
  }

  async function edit(productId: string, change: StockCountDraftEdit) {
    const before = queryClient.getQueryData(query.queryKey);
    const updated = await editStockCountDraft(id, editorId, productId, change);
    await queryClient.cancelQueries({ queryKey: query.queryKey, exact: true });
    queryClient.setQueryData<StockCountDraft>(query.queryKey, (current) =>
      current?.state === "active" && updated.state === "active" && current.revision > updated.revision ? current : updated);
    if (before?.state === "active" && updated.state === "active") onWrite(before.revision, updated.revision);
    return updated;
  }

  function stage(productId: string, field: "quantity" | "note", value: string, row?: StockCountDraftItem) {
    const previous = pendingRef.current[productId] ?? {
      revision: row?.revision ?? null,
      quantity: row?.quantity?.toString() ?? "",
      note: row?.note ?? "",
    };
    local(productId, { ...previous, [field]: value });
  }

  async function persist(productId: string, replace?: { revision: number | null }): Promise<void> {
    const inFlight = writes.current.get(productId);
    if (inFlight) await inFlight;
    const entry = pendingRef.current[productId];
    if (!entry) return;
    if (entry.conflict && !replace) throw new Error("Kontrollera ändringarna innan du sparar.");
    const invalid = entry.quantity.trim() && wholeNumber(entry.quantity, 0, maxStockQuantity);
    if (invalid) throw new Error(invalid);
    const writing = (async () => {
      try {
        const updated = await edit(productId, {
          action: "update", revision: replace ? replace.revision : entry.revision,
          quantity: entry.quantity.trim() ? Number(entry.quantity) : null, note: entry.note || null,
        });
        const latest = pendingRef.current[productId];
        if (latest === entry) local(productId);
        else if (latest && updated.state === "active") {
          const row = updated.items.find((item) => item.productId === productId);
          local(productId, { ...latest, revision: row?.revision ?? null, conflict: false });
        }
      } catch (error) {
        const latest = pendingRef.current[productId];
        if (latest && error instanceof ApiError && error.code === "DRAFT_CHANGED") {
          local(productId, { ...latest, conflict: true });
        }
        void queryClient.invalidateQueries({ queryKey: stockCountDraftQuery.queryKey });
        throw error;
      }
    })();
    writes.current.set(productId, writing);
    try {
      await writing;
    } finally {
      if (writes.current.get(productId) === writing) writes.current.delete(productId);
    }
  }

  async function flush() {
    await Promise.all(Object.keys(pendingRef.current).map((productId) => persist(productId)));
  }

  return { draft, pending, edit, stage, persist, flush, clear: local };
}
