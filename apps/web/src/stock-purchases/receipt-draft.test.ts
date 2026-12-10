import { expect, test } from "bun:test";
import { defaultParseSearch, defaultStringifySearch } from "@tanstack/react-router";
import { readStockRecordsSearch } from "~/stock-records/search";
import { applyStockPurchaseScan, draftLine, findStockPurchaseScan, minorAmount, receiptAmounts } from "./receipt-draft";

test("cans get the default pant unless the line or a separate receipt pant says otherwise", () => {
  const cans = { ...draftLine(), productId: "cider", quantity: "2", unitsPerPack: "3", unitPrice: "11,84" };
  expect(receiptAmounts([{ draft: cans, isCan: true }])).toMatchObject({
    recorded: 7104 + 1200, totalPant: 1200, amounts: [{ pantMinor: 1200, submitted: {
      productId: "cider", quantity: 2, unitsPerPack: 3, netAmountMinor: 7104, purchasePriceMinor: 1184, pantPerCanMinor: null,
    } }],
  });
  expect(receiptAmounts([{ draft: { ...cans, pantPerCan: "1,25" }, isCan: true }])).toMatchObject({
    totalPant: 750, amounts: [{ submitted: { pantPerCanMinor: 125 } }],
  });
  expect(receiptAmounts([{ draft: cans, isCan: true }], minorAmount("12,00"))).toMatchObject({ recorded: 7104, totalPant: 0 });

  const discounted = receiptAmounts([{ draft: { ...cans, exactNet: "71,03" }, isCan: true }]).amounts[0]!.submitted;
  expect(discounted).toMatchObject({ netAmountMinor: 7103 });
  expect(discounted.purchasePriceMinor).toBeUndefined();
  expect(receiptAmounts([{ draft: { ...cans, pantPerCan: "1,25" }, isCan: false }])).toMatchObject({
    totalPant: 0, amounts: [{ pantMinor: null, submitted: { pantPerCanMinor: null } }],
  });
});

test("a scanner handoff keeps leading zeroes and transfers quantity and exact öre to the receipt", () => {
  for (const barcode of ["07310000000002", "7310000000002"]) {
    const search = defaultParseSearch(defaultStringifySearch({ liquorBarcode: barcode }));
    const { liquorBarcode } = readStockRecordsSearch(search);
    expect(liquorBarcode).toBe(barcode);
    expect(findStockPurchaseScan([], liquorBarcode!)).toEqual({ barcode });
    const registered = { id: "snaps", barcodes: [barcode] };
    expect(findStockPurchaseScan([registered], liquorBarcode!)).toEqual({ product: registered });

    const scanned = applyStockPurchaseScan([draftLine()], registered.id, "3", "10,07")!;
    const rescanned = applyStockPurchaseScan(scanned, registered.id, "4", "10,07")!;
    expect(rescanned).toHaveLength(1);
    expect(rescanned[0]?.key).toBe(scanned[0]?.key);
    expect(receiptAmounts(rescanned.map((draft) => ({ draft, isCan: false })))).toMatchObject({
      recorded: 4028, totalPant: 0, amounts: [{ submitted: { productId: "snaps", quantity: 4, netAmountMinor: 4028 } }],
    });
  }
});
