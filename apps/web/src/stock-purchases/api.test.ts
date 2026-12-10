import { afterAll, expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";
import { createDatabaseTestApp } from "../../../api/src/auth/test-app";
import { signedInAsAdmin } from "../../../api/src/auth/test-access";
import { catalogueRequest } from "~/catalogue/api";
import { fridgeQuery } from "~/fridge/api";
import { jsonRequest } from "~/shared/api";
import { saveStockPurchase, stockPurchaseQuery, stockPurchasesQuery } from "./api";
import { voidRecord } from "~/records/api";
import { saveStockPurchaseOptions, voidStockPurchaseOptions } from "./mutations";
import { draftLine, minorAmount, receiptAmounts } from "./receipt-draft";

const time = "2026-12-09T09:00:00.000Z";
const productId = crypto.randomUUID();
const saved: StockPurchase = {
  id: crypto.randomUUID(), status: "saved", effectiveAt: time, recordedAt: time, supplier: null, accountId: null, savedBy: null,
  backdatingReason: null, voidedAt: null, voidedBy: null, voidReason: null,
  receiptTotalMinor: null, pantMinor: null, returnedPantMinor: 0, note: null,
  lines: [{ id: crypto.randomUUID(), productId, quantity: 2, unitsPerPack: null, netAmountMinor: 2000, pantMinor: 400, note: null }],
  movements: [{ productId, bottleId: null, quantity: 2, unitCostMinor: 1000, balanceBefore: 0, balanceAfter: 2, averageCostAfterMinor: 1000 }],
};

test("a malformed successful save keeps the operation key for the retry", async () => {
  const body = { effectiveAt: time, lines: [{ productId, quantity: 2, netAmountMinor: 2000 }] };
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...saved, movements: [{ ...saved.movements[0], balanceAfter: "2" }] }, { status: 201 }))
    .mockResolvedValueOnce(Response.json(saved, { status: 201 }));
  try {
    expect(await saveStockPurchase(body).catch((error: unknown) => error)).toMatchObject({ status: 502, code: "INVALID_RESPONSE" });
    expect(await saveStockPurchase(body)).toEqual(saved);
    const operationKeys = fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"));
    expect(operationKeys).toEqual([expect.any(String), operationKeys[0]]);
  } finally {
    fetch.mockRestore();
  }
});

test("a malformed receipt does not replace a cached Inköp", async () => {
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(saved))
    .mockResolvedValueOnce(Response.json({ ...saved, effectiveAt: "yesterday" }));
  const queryClient = new QueryClient();
  const query = stockPurchaseQuery(saved.id);
  try {
    expect(await queryClient.fetchQuery(query)).toEqual(saved);
    expect(await queryClient.fetchQuery({ ...query, staleTime: 0 }).catch((error: unknown) => error)).toMatchObject({
      status: 502, code: "INVALID_RESPONSE",
    });
    expect(queryClient.getQueryData(query.queryKey)).toEqual(saved);
  } finally {
    queryClient.clear();
    fetch.mockRestore();
  }
});

const { app, available, close } = createDatabaseTestApp(signedInAsAdmin);
afterAll(close);

test.skipIf(!available)("a receipt saved from the browser lists, reads back and stocks the fridge", async () => {
  const fetch = spyOn(globalThis, "fetch");
  fetch.mockImplementation(Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(app.request(String(input), init)),
    { preconnect: globalThis.fetch.preconnect },
  ));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    const { id: productId } = await catalogueRequest<{ id: string }>("", jsonRequest("POST", {
      name: "Discounted cans " + crypto.randomUUID(), kind: "unit", container: "can", shelf: "beer", barcodes: [],
      initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
    }));
    const draft = { ...draftLine(), productId, quantity: "2", unitsPerPack: "3", exactNet: "71,03", note: "Rabatt" };
    const pantMinor = minorAmount("12,00");
    const { amounts } = receiptAmounts([{ draft, isCan: true }], pantMinor);
    const effectiveAt = new Date(Date.now() - 10_000).toISOString();

    const save = queryClient.getMutationCache().build(queryClient, saveStockPurchaseOptions(queryClient));
    const receipt = await save.execute({
      effectiveAt, lines: amounts.map(({ submitted }) => submitted),
      pantMinor, returnedPantMinor: 400, receiptTotalMinor: 8323, note: "Även snacks",
    });
    expect(receipt).toMatchObject({
      status: "saved", effectiveAt, receiptTotalMinor: 8323, pantMinor: 1200, returnedPantMinor: 400, note: "Även snacks",
      lines: [{ productId, quantity: 2, unitsPerPack: 3, netAmountMinor: 7103, pantMinor: 0, note: "Rabatt" }],
      movements: [{ productId, quantity: 6, balanceBefore: 0, balanceAfter: 6 }],
    });
    expect(await queryClient.fetchQuery({ ...stockPurchaseQuery(receipt.id), staleTime: 0 })).toEqual(receipt);
    expect(await queryClient.fetchQuery(stockPurchasesQuery)).toContainEqual({
      id: receipt.id, status: "saved", effectiveAt, recordedAt: receipt.recordedAt, supplier: null,
    });
    expect((await queryClient.fetchQuery(fridgeQuery)).find(({ id }) => id === productId)).toMatchObject({ availability: "In stock" });

    const later = new Date(Date.now() + 10 * 60_000).toISOString();
    await expect(saveStockPurchase({ effectiveAt: later, lines: [{ productId, quantity: 1, netAmountMinor: 100 }] }))
      .rejects.toMatchObject({ status: 400, code: "FUTURE_EFFECTIVE_TIME", message: expect.stringContaining("fem minuter") });
    // Liquor arrives as bottles of the product's volume, so a liquor product without one is refused.
    const { id: liquor } = await catalogueRequest<{ id: string }>("", jsonRequest("POST", {
      name: "Snaps " + crypto.randomUUID(), kind: "liquor", barcodes: [], initialPrice: { amountMinor: 0, effectiveDate: "2025-01-01" },
    }));
    await expect(saveStockPurchase({ effectiveAt, lines: [{ productId: liquor, quantity: 1, netAmountMinor: 100 }] }))
      .rejects.toMatchObject({ status: 400, code: "INVALID_INPUT" });

    const voidPurchase = queryClient.getMutationCache().build(queryClient, voidStockPurchaseOptions(queryClient));
    expect(await voidPurchase.execute({ id: receipt.id, reason: "Fel kvitto" }))
      .toMatchObject({ id: receipt.id, kind: "stock-purchase", status: "void", voidReason: "Fel kvitto" });
    expect(await queryClient.fetchQuery(stockPurchaseQuery(receipt.id)))
      .toMatchObject({ status: "void", voidReason: "Fel kvitto", movements: [] });
    await expect(voidRecord(receipt.id, { reason: "Igen" }))
      .rejects.toMatchObject({ status: 409, code: "RECORD_ALREADY_VOID", message: "Händelsen är redan makulerad." });
    expect((await queryClient.fetchQuery(fridgeQuery)).find(({ id }) => id === productId)).toMatchObject({ availability: "Sold out" });
  } finally {
    queryClient.clear();
    fetch.mockRestore();
  }
});
