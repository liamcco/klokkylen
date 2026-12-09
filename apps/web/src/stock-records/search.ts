export function readStockRecordsSearch(search: Record<string, unknown>): { liquorBarcode?: string } {
  const barcode = search.liquorBarcode;
  return typeof barcode === "string" && barcode.trim() && barcode.length <= 128 && !/[\r\n\0]/.test(barcode)
    ? { liquorBarcode: barcode.trim() }
    : {};
}
