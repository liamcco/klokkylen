import { afterAll, expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import type { StockCount } from "@klokkylen/contracts/stock-counts";
import { createDatabaseTestApp } from "../../../api/src/auth/test-app";
import type { AdminAccess } from "../../../api/src/auth/viewer";
import { ApiError, jsonRequest } from "~/shared/api";
import { catalogueRequest } from "~/catalogue/api";
import { expectedStockQuery, saveStockCount, stockCountQuery, stockCountsQuery } from "./api";
import { saveStockCountOptions, voidStockCountOptions } from "./mutations";

let access: AdminAccess = "granted";
const { app, available, close } = createDatabaseTestApp({
  resolveViewer: async () => ({ accountId: null, name: "Test admin", adminAccess: async () => access }),
});
afterAll(close);

function stockCount(id: string, time: string): StockCount {
  return {
    id, status: "saved", effectiveAt: time, recordedAt: time, partial: true, fromReport: false, accountId: null,
    savedBy: null, backdatingReason: null, voidedAt: null, voidedBy: null, voidReason: null, note: null, report: null,
    items: [{
      productId: crypto.randomUUID(), productName: "Öl", quantity: 1, note: null, expectedQuantity: 2, difference: -1,
      openingStock: false, unitCostMinor: 1000, unknownCost: false,
    }],
    bottles: [], movements: [],
  };
}

test("a malformed successful save keeps the operation key for the retry", async () => {
  const time = "2026-12-09T09:00:00.000Z";
  const body = { effectiveAt: time, partial: true, items: [{ productId: crypto.randomUUID(), quantity: 2 }] };
  const saved = stockCount(crypto.randomUUID(), time);
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...saved, recordedAt: "yesterday" }, { status: 201 }))
    .mockResolvedValueOnce(Response.json(saved, { status: 201 }));
  try {
    expect(await saveStockCount(body).catch((error: unknown) => error)).toMatchObject({ status: 502, code: "INVALID_RESPONSE" });
    expect(await saveStockCount(body)).toEqual(saved);
    const operationKeys = fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"));
    expect(operationKeys).toHaveLength(2);
    expect(operationKeys[0]).toEqual(expect.any(String));
    expect(operationKeys[1]).toBe(operationKeys[0]);
  } finally {
    fetch.mockRestore();
  }
});

test("malformed count data does not replace a cached stock count", async () => {
  const detail = stockCount(crypto.randomUUID(), "2026-12-09T09:00:00.000Z");
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(detail))
    .mockResolvedValueOnce(Response.json({ ...detail, items: [{ ...detail.items[0], difference: "1" }] }));
  const queryClient = new QueryClient();
  const query = stockCountQuery(detail.id);
  try {
    expect(await queryClient.fetchQuery(query)).toEqual(detail);
    expect(await queryClient.fetchQuery({ ...query, staleTime: 0 }).catch((error: unknown) => error)).toMatchObject({
      status: 502, code: "INVALID_RESPONSE",
    });
    expect(queryClient.getQueryData(query.queryKey)).toEqual(detail);
  } finally {
    queryClient.clear();
    fetch.mockRestore();
  }
});

test.skipIf(!available)("the browser queries and mutations share the live Stock count contract", async () => {
  const fetch = spyOn(globalThis, "fetch");
  fetch.mockImplementation(Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(app.request(String(input), init)),
    { preconnect: globalThis.fetch.preconnect },
  ));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    const { id: productId } = await catalogueRequest<{ id: string }>("", jsonRequest("POST", {
      name: "Stock count HTTP " + crypto.randomUUID(), kind: "unit", container: "can", shelf: "beer", barcodes: [],
      initialPrice: { amountMinor: 1000, effectiveDate: "2025-01-01" },
    }));
    const items = [{ productId, quantity: 5, note: "Reserv", openingUnitCostMinor: 900 }];
    const effectiveAt = new Date(Date.now() - 3_600_000).toISOString();
    const expected = expectedStockQuery(effectiveAt);
    expect((await queryClient.fetchQuery(expected)).find(({ id }) => id === productId)?.expectedStock).toBeNull();

    const save = queryClient.getMutationCache().build(queryClient, saveStockCountOptions(queryClient));
    const saved = await save.execute({ effectiveAt, partial: true, items });
    expect(saved).toMatchObject({
      effectiveAt, status: "saved", partial: true,
      items: [{ productId, quantity: 5, note: "Reserv", openingStock: true, unitCostMinor: 900, unknownCost: false }],
    });
    expect(await queryClient.fetchQuery(stockCountsQuery)).toContainEqual({
      id: saved.id, status: "saved", effectiveAt, recordedAt: saved.recordedAt, partial: true, fromReport: false,
    });
    expect((await queryClient.fetchQuery(expectedStockQuery(undefined))).find(({ id }) => id === productId)?.expectedStock).toBe(5);
    expect(await queryClient.fetchQuery(stockCountQuery(saved.id))).toEqual(saved);

    const voidCount = queryClient.getMutationCache().build(queryClient, voidStockCountOptions(queryClient));
    await voidCount.execute({ id: saved.id, reason: "Räknade fel hylla" });
    expect(await queryClient.fetchQuery(stockCountQuery(saved.id))).toMatchObject({
      status: "void", voidReason: "Räknade fel hylla", items: [{ quantity: 5, expectedQuantity: null }],
    });
    expect(await saveStockCount({ partial: true, items: [{ productId, quantity: -1 }] }).catch((error: unknown) => error)).toMatchObject({
      status: 400, code: "INVALID_INPUT",
    });

    access = "denied";
    await expect(saveStockCount({ partial: true, items })).rejects.toThrow("Bara Klokkylens administratörer");
    access = "renewal-required";
    await expect(saveStockCount({ partial: true, items })).rejects.toThrow("Förnya den");
    access = "granted";
    const missing = await queryClient.fetchQuery(stockCountQuery(crypto.randomUUID())).catch((error: unknown) => error);
    expect(missing).toBeInstanceOf(ApiError);
    expect(missing).toMatchObject({ status: 404, code: "NOT_FOUND" });
  } finally {
    queryClient.clear();
    access = "granted";
    fetch.mockRestore();
  }
});
