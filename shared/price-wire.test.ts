import { expect, test } from "bun:test";
import { isPriceEntry, parsePriceBody } from "./price-wire";

test("parses a price with a whole minor amount and a real calendar date", () => {
  expect(parsePriceBody({ amountMinor: 2500, effectiveDate: "2026-12-10" })).toEqual({
    value: { amountMinor: 2500, effectiveDate: "2026-12-10" },
  });
  expect(parsePriceBody({ amountMinor: 0, effectiveDate: "2099-01-01" })).toHaveProperty("value");
  for (const body of [null, [], {}, { amountMinor: -1, effectiveDate: "2026-12-10" },
    { amountMinor: 1.5, effectiveDate: "2026-12-10" }, { amountMinor: 2 ** 31, effectiveDate: "2026-12-10" },
    { amountMinor: "10", effectiveDate: "2026-12-10" }, { amountMinor: 10, effectiveDate: "2026-02-30" },
    { amountMinor: 10, effectiveDate: "2026-12-10T00:00:00Z" }]) {
    expect(parsePriceBody(body)).toHaveProperty("error");
  }
});

test("recognises a price entry and rejects a malformed one", () => {
  const entry = {
    id: crypto.randomUUID(), status: "void", amountMinor: 3000, effectiveDate: "2026-12-10",
    savedAt: "2026-12-10T10:00:00.000Z", savedBy: null, voidedAt: "2026-12-10T11:00:00.000Z", voidedBy: "Admin", voidReason: "Wrong",
  };
  expect(isPriceEntry(entry)).toBe(true);
  expect(isPriceEntry({ ...entry, status: "deleted" })).toBe(false);
  expect(isPriceEntry({ ...entry, voidReason: undefined })).toBe(false);
  expect(isPriceEntry({ ...entry, effectiveDate: "2026-13-01" })).toBe(false);
});
