import { readHistoryDate, readHistoryRange, type HistoryRange } from "@klokkylen/contracts/history";
import { recordKinds, type RecordKind as LedgerRecordKind, type RecordStatus } from "@klokkylen/contracts/ledger";

export type RecordKind = "count" | "stock-purchase";

/** What narrows the Händelser list. Kept in the URL so a filtered view can be shared and survives a reload. */
export type RecordLogFilters = {
  q?: string;
  kinds?: LedgerRecordKind[];
  status?: RecordStatus;
  by?: string[];
  products?: string[];
  tags?: string[];
  liquor?: true;
  range?: Exclude<HistoryRange, "all">;
  from?: string;
  through?: string;
};

export type StockRecordsSearch = RecordLogFilters & {
  record?: { kind: RecordKind; id: string };
  liquorBarcode?: string;
  draft?: RecordKind;
};

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function readList<T>(value: unknown, read: (item: unknown) => T | undefined) {
  if (!Array.isArray(value)) return undefined;
  const items = [...new Set(value.map(read).filter((item): item is T => item !== undefined))];
  return items.length ? items : undefined;
}

export function readRecordFilters(search: Record<string, unknown>): RecordLogFilters {
  const from = readHistoryDate(search.from);
  const through = readHistoryDate(search.through);
  const range = readHistoryRange(search.range);
  const text = (item: unknown, limit: number) => typeof item === "string" && item.trim() && item.length <= limit ? item : undefined;
  const filters: RecordLogFilters = {
    q: typeof search.q === "string" ? search.q.replaceAll("\0", "").trim().slice(0, 100) || undefined : undefined,
    kinds: readList(search.kinds, (item) => recordKinds.find((kind) => kind === item)),
    status: search.status === "saved" || search.status === "void" ? search.status : undefined,
    by: readList(search.by, (item) => typeof item === "string" && (uuid.test(item) || item.startsWith("name:")) ? text(item, 120) : undefined),
    products: readList(search.products, (item) => typeof item === "string" && uuid.test(item) ? item : undefined),
    tags: readList(search.tags, (item) => text(item, 60)),
    liquor: search.liquor === true ? true : undefined,
    range: range && range !== "all" && !from && !through ? range : undefined,
    from,
    through: from && through && from > through ? undefined : through,
  };
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined));
}

export function readStockRecordsSearch(search: Record<string, unknown>): StockRecordsSearch {
  const filters = readRecordFilters(search);
  if (typeof search.productId === "string" && uuid.test(search.productId) && !filters.products) filters.products = [search.productId];
  const record = search.record;
  if (record && typeof record === "object" && "kind" in record && "id" in record
      && (record.kind === "count" || record.kind === "stock-purchase")
      && typeof record.id === "string" && uuid.test(record.id)) {
    return { ...filters, record: { kind: record.kind, id: record.id } };
  }
  const barcode = search.liquorBarcode;
  if (typeof barcode === "string" && barcode.trim() && barcode.length <= 128 && !/[\r\n\0]/.test(barcode)) {
    return { ...filters, liquorBarcode: barcode.trim() };
  }
  return search.draft === "count" || search.draft === "stock-purchase" ? { ...filters, draft: search.draft } : filters;
}

export function filtersOf(search: StockRecordsSearch): RecordLogFilters {
  const { record: _record, liquorBarcode: _barcode, draft: _draft, ...filters } = search;
  return filters;
}

export function isFiltered(filters: RecordLogFilters) {
  return Object.keys(filters).length > 0;
}
