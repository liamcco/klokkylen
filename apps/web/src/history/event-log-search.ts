import { historyEventSearchLimit, readHistoryDate, readHistoryEventKind, readHistoryProductId, readHistoryRange } from "@klokkylen/contracts/history";
import type { EventLogSearch } from "./api";

export function readEventLogSearch(search: Record<string, unknown>, defaultRange: EventLogSearch["range"] = "all"): EventLogSearch {
  const from = readHistoryDate(search.from);
  const through = readHistoryDate(search.through);

  return {
    range: readHistoryRange(String(search.range)) ?? defaultRange,
    at: typeof search.at === "string" && Number.isFinite(Date.parse(search.at)) ? search.at : undefined,
    scope: search.scope === "liquor" ? "liquor" : undefined,
    productId: readHistoryProductId(search.productId),
    kind: readHistoryEventKind(search.kind),
    from,
    through: from && through && from > through ? undefined : through,
    q: typeof search.q === "string" ? search.q.replaceAll("\0", "").trim().slice(0, historyEventSearchLimit) || undefined : undefined,
    older: typeof search.older === "string" && typeof search.newer !== "string" ? search.older : undefined,
    newer: typeof search.newer === "string" && typeof search.older !== "string" ? search.newer : undefined,
  };
}
