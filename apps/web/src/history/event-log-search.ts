import { historyEventSearchLimit, readHistoryActor, readHistoryDate, readHistoryEventKind, readHistoryProductId, readHistoryRange, readHistoryTag } from "@klokkylen/contracts/history";
import type { EventLogSearch } from "./api";

function readSelections<T>(value: unknown, read: (value: unknown) => T | undefined) {
  if (!Array.isArray(value)) return undefined;
  const selections = [...new Set(value.map(read).filter((item) => item !== undefined))];
  return selections.length ? selections : undefined;
}

export function readEventLogSearch(search: Record<string, unknown>, defaultRange: EventLogSearch["range"] = "all"): EventLogSearch {
  const from = readHistoryDate(search.from);
  const through = readHistoryDate(search.through);

  return {
    range: readHistoryRange(String(search.range)) ?? defaultRange,
    at: typeof search.at === "string" && Number.isFinite(Date.parse(search.at)) ? search.at : undefined,
    scope: search.scope === "liquor" ? "liquor" : undefined,
    productId: readHistoryProductId(search.productId),
    kind: readHistoryEventKind(search.kind),
    by: readSelections(search.by, readHistoryActor),
    actions: readSelections(search.actions, readHistoryEventKind),
    products: readSelections(search.products, readHistoryProductId),
    tags: readSelections(search.tags, readHistoryTag),
    from,
    through: from && through && from > through ? undefined : through,
    q: typeof search.q === "string" ? search.q.replaceAll("\0", "").trim().slice(0, historyEventSearchLimit) || undefined : undefined,
    older: typeof search.older === "string" && typeof search.newer !== "string" ? search.older : undefined,
    newer: typeof search.newer === "string" && typeof search.older !== "string" ? search.newer : undefined,
  };
}
