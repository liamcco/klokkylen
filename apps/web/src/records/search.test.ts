import { expect, test } from "bun:test";
import { readStockRecordsSearch } from "./search";

test("stock record links choose a single view and keep scanned barcodes intact", () => {
  const record = { kind: "stock-purchase", id: "12345678-1234-1234-1234-123456789abc" } as const;
  expect(readStockRecordsSearch({ record, liquorBarcode: "00123", draft: "count" })).toEqual({ record });
  expect(readStockRecordsSearch({ record: { ...record, id: "invalid" }, liquorBarcode: " 00123 " }))
    .toEqual({ liquorBarcode: "00123" });
  expect(readStockRecordsSearch({ liquorBarcode: "01\n23", draft: "count" })).toEqual({ draft: "count" });
  expect(readStockRecordsSearch({ draft: "unknown" })).toEqual({});
});
