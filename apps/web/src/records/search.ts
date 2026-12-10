export type RecordKind = "count" | "stock-purchase";

export type StockRecordsSearch = {
  productId?: string;
  record?: { kind: RecordKind; id: string };
  liquorBarcode?: string;
  draft?: RecordKind;
};

export function readStockRecordsSearch(search: Record<string, unknown>): StockRecordsSearch {
  if (typeof search.productId === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(search.productId)) return { productId: search.productId };
  const record = search.record;
  if (record && typeof record === "object" && "kind" in record && "id" in record
      && (record.kind === "count" || record.kind === "stock-purchase")
      && typeof record.id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(record.id)) {
    return { record: { kind: record.kind, id: record.id } };
  }
  const barcode = search.liquorBarcode;
  return typeof barcode === "string" && barcode.trim() && barcode.length <= 128 && !/[\r\n\0]/.test(barcode)
    ? { liquorBarcode: barcode.trim() }
    : search.draft === "count" || search.draft === "stock-purchase" ? { draft: search.draft } : {};
}
