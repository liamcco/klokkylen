import type { WriteOffKind } from "@klokkylen/contracts/write-offs";

export type WriteOffsSearch = {
  kind: WriteOffKind;
  /** A saved record opened in its detail view. */
  record?: string;
  /** Opens the form for a new record. */
  draft?: true;
};

const recordId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function readWriteOffsSearch(search: Record<string, unknown>): WriteOffsSearch {
  const kind = search.kind === "representation" ? "representation" : "waste";
  if (typeof search.record === "string" && recordId.test(search.record)) return { kind, record: search.record };
  return search.draft === true || search.draft === "true" ? { kind, draft: true } : { kind };
}
