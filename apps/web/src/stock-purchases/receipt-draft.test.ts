import { afterAll, expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { createDatabaseTestApp } from "../../../api/src/auth/test-app";
import { signedInAsAdmin } from "../../../api/src/auth/test-access";
import { catalogueRequest, productsQuery } from "~/catalogue/api";
import { liquorProductsQuery } from "~/liquor/api";
import { jsonRequest } from "~/shared/api";
import { defaultParseSearch, defaultStringifySearch } from "@tanstack/react-router";
import { readStockRecordsSearch } from "~/stock-records/search";
import { stockPurchaseQuery } from "./api";
import { saveStockPurchaseOptions } from "./mutations";
import { applyStockPurchaseScan, draftLine, findStockPurchaseScan, minorAmount, receiptAmounts } from "./receipt-draft";

test("a legacy pack keeps its exact net amount and pant in preview and carries them into the correction", () => {
  const original = {
    id: "old-line", productId: "cider", quantity: 1, unitsPerPack: 3,
    netAmountMinor: 1000, pantMinor: 101, note: "Rabatt",
  };
  const draft = draftLine(original);
  const unchanged = receiptAmounts([{ draft, isCan: true }]);
  expect(unchanged).toMatchObject({
    recorded: 1101,
    amounts: [{ pantMinor: 101, submitted: {
      id: original.id, quantity: 1, unitsPerPack: 3, netAmountMinor: 1000, note: "Rabatt", keepRecordedPant: true,
    } }],
  });
  expect(unchanged.amounts[0]?.submitted.purchasePriceMinor).toBeUndefined();
  expect(receiptAmounts([{ draft: { ...draft, pantPerCan: "0,35" }, isCan: true }])).toMatchObject({
    recorded: 1105, totalPant: 105, amounts: [{ submitted: { pantPerCanMinor: 35 } }],
  });
  expect(receiptAmounts([{ draft: draftLine({ ...original, pantMinor: null }), isCan: true }])).toMatchObject({
    recorded: 1000, totalPant: 0,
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

const { app, available, close } = createDatabaseTestApp(signedInAsAdmin);
afterAll(close);

test.skipIf(!available)("a new receipt saves an exact discounted pack, pant, and total and can correct them independently", async () => {
  const fetch = spyOn(globalThis, "fetch");
  fetch.mockImplementation(Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(app.request(String(input), init)),
    { preconnect: globalThis.fetch.preconnect },
  ));
  const queryClient = new QueryClient();
  try {
    const { id: productId } = await catalogueRequest<{ id: string }>("", jsonRequest("POST", {
      name: "Discounted cans " + crypto.randomUUID(), kind: "unit", container: "can", shelf: "beer", barcodes: [],
      initialPrice: { amountMinor: 0, effectiveDate: "2025-01-01" },
    }));
    const [scanned] = applyStockPurchaseScan([], productId, "2", "", "71,03")!;
    const draft = { ...scanned!, unitsPerPack: "3", note: "Rabatt" };
    const pantMinor = minorAmount("12,00");
    const returnedPantMinor = minorAmount("4,00")!;
    const receiptTotalMinor = minorAmount("85,23", true);
    const preview = receiptAmounts([{ draft, isCan: true }], pantMinor);
    expect(preview.recorded).toBe(7103);
    expect(preview.totalPant).toBe(0);
    expect(preview.amounts[0]?.submitted.purchasePriceMinor).toBeUndefined();

    const save = queryClient.getMutationCache().build(queryClient, saveStockPurchaseOptions(queryClient));
    const arrivedAt = new Date(Date.now() - 10_000).toISOString();
    const { id } = await save.execute({
      arrivedAt, lines: preview.amounts.map(({ submitted }) => submitted),
      pantMinor, returnedPantMinor, receiptTotalMinor, receiptNote: "Även snacks", reason: "",
    });
    const saved = await queryClient.fetchQuery(stockPurchaseQuery(id));
    expect(saved).toMatchObject({
      receiptTotalMinor: 8523, legacyPantMinor: 1200, legacyReturnedPantMinor: 400, receiptNote: "Även snacks",
      lines: [{ productId, quantity: 2, unitsPerPack: 3, netAmountMinor: 7103, pantMinor: 0, note: "Rabatt" }],
    });

    const changed = { ...draftLine(saved.lines[0]!), exactNet: "71,07", pantPerCan: "1,25" };
    const corrected = receiptAmounts([{ draft: changed, isCan: true }]);
    expect(corrected.recorded).toBe(7857);
    const correct = queryClient.getMutationCache().build(queryClient, saveStockPurchaseOptions(queryClient, id));
    await correct.execute({
      arrivedAt, lines: corrected.amounts.map(({ submitted }) => submitted),
      pantMinor: null, returnedPantMinor: 100, receiptTotalMinor: null, receiptNote: "", reason: "Pant per burk", revision: saved.revision,
    });
    expect(await queryClient.fetchQuery(stockPurchaseQuery(id))).toMatchObject({
      receiptTotalMinor: null, legacyReturnedPantMinor: 100,
      lines: [{ productId, quantity: 2, unitsPerPack: 3, netAmountMinor: 7107, pantMinor: 750, note: "Rabatt" }],
      audit: [{ previousReceipt: { receiptTotalMinor: 8523, legacyPantMinor: 1200, legacyReturnedPantMinor: 400, lines: saved.lines } }, {}],
    });
  } finally {
    queryClient.clear();
    fetch.mockRestore();
  }
});

test.skipIf(!available)("an unknown Sprit barcode can be registered and handed off to a saved Inköp", async () => {
  const fetch = spyOn(globalThis, "fetch");
  fetch.mockImplementation(Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(app.request(String(input), init)),
    { preconnect: globalThis.fetch.preconnect },
  ));
  const queryClient = new QueryClient();
  try {
    const barcode = "0" + crypto.randomUUID();
    const search = readStockRecordsSearch(defaultParseSearch(defaultStringifySearch({ liquorBarcode: barcode })));
    const catalogue = await queryClient.fetchQuery(productsQuery);
    expect(findStockPurchaseScan(catalogue.products, search.liquorBarcode!)).toEqual({ barcode });
    const { id: productId } = await catalogueRequest<{ id: string }>("", jsonRequest("POST", {
      name: "Scanned liquor " + crypto.randomUUID(), kind: "liquor", barcodes: [barcode],
      initialPrice: { amountMinor: 0, effectiveDate: "2025-01-01" },
    }));
    await queryClient.invalidateQueries({ queryKey: productsQuery.queryKey });
    const registered = await queryClient.fetchQuery(productsQuery);
    const handoff = findStockPurchaseScan(registered.products, barcode);
    expect(handoff).toMatchObject({ product: { id: productId, barcodes: [barcode] } });
    if (!handoff.product) throw new Error("The scanned product was not registered.");

    const drafts = applyStockPurchaseScan([draftLine()], handoff.product.id, "3", "19,99")!;
    const preview = receiptAmounts(drafts.map((draft) => ({ draft, isCan: false })));
    const save = queryClient.getMutationCache().build(queryClient, saveStockPurchaseOptions(queryClient));
    const { id } = await save.execute({
      arrivedAt: new Date(Date.now() - 10_000).toISOString(), lines: preview.amounts.map(({ submitted }) => submitted),
      receiptTotalMinor: preview.recorded, receiptNote: "", reason: "",
    });
    expect(await queryClient.fetchQuery(stockPurchaseQuery(id))).toMatchObject({
      receiptTotalMinor: 5997, lines: [{ productId, quantity: 3, netAmountMinor: 5997, pantMinor: null }],
    });
    expect((await queryClient.fetchQuery(liquorProductsQuery)).find(({ id }) => id === productId)).toMatchObject({
      unopened: 3, opened: 0,
    });
  } finally {
    queryClient.clear();
    fetch.mockRestore();
  }
});
