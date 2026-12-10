import { afterAll, expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { createDatabaseTestApp } from "../../../api/src/auth/test-app";
import type { AdminAccess } from "../../../api/src/auth/viewer";
import { ApiError, jsonRequest } from "~/shared/api";
import { catalogueRequest } from "~/catalogue/api";
import { correctStockCount, saveStockCount, stockCountQuery, stockCountsQuery, zeroCheckQuery } from "./api";
import { correctStockCountOptions, saveStockCountOptions } from "./mutations";

let access: AdminAccess = "granted";
const { app, available, close } = createDatabaseTestApp({
  resolveViewer: async () => ({ accountId: null, name: "Test admin", adminAccess: async () => access }),
});
afterAll(close);

test("a malformed successful save keeps the operation key for the retry", async () => {
  const id = crypto.randomUUID();
  const time = "2026-12-09T09:00:00.000Z";
  const body = { countedAt: time, items: [{ productId: crypto.randomUUID(), quantity: 2 }] };
  const saved = { id, countedAt: time, savedAt: time, accountId: null };
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...saved, savedAt: "yesterday" }, { status: 201 }))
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

test("malformed reconciliation data does not replace a cached stock count", async () => {
  const id = crypto.randomUUID();
  const time = "2026-12-09T09:00:00.000Z";
  const detail = {
    id, countedAt: time, savedAt: time, accountId: null, savedBy: null, report: null,
    items: [{
      productId: crypto.randomUUID(), productName: "Öl", quantity: 1, note: null,
      openingUnitCostMinor: null, openingCostCountId: null, revision: 1, previousCountedAt: null,
      expectedQuantity: 2, inferredSales: 1, stockAdjustment: 0, corrections: [],
    }],
  };
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(detail))
    .mockResolvedValueOnce(Response.json({ ...detail, items: [{ ...detail.items[0], inferredSales: "1" }] }));
  const queryClient = new QueryClient();
  const query = stockCountQuery(id);
  try {
    expect(await queryClient.fetchQuery(query)).toEqual(detail);
    expect(await queryClient.fetchQuery(query).catch((error: unknown) => error)).toMatchObject({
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
    const items = [{ productId, quantity: 5, note: "Reserv" }];
    const countedAt = new Date(Date.now() - 3_600_000).toISOString();
    const zeroCheck = zeroCheckQuery(countedAt);
    expect((await queryClient.fetchQuery(zeroCheck)).find(({ id }) => id === productId)?.expectedStock).toBeNull();

    const save = queryClient.getMutationCache().build(queryClient, saveStockCountOptions(queryClient));
    const saved = await save.execute({ countedAt, items });
    expect(saved).toEqual({ id: expect.any(String), countedAt, savedAt: expect.any(String), accountId: null });
    expect(new Date(saved.savedAt).toISOString()).toBe(saved.savedAt);
    expect(await queryClient.fetchQuery(stockCountsQuery)).toContainEqual({ ...saved, fromReport: false });
    expect((await queryClient.fetchQuery(zeroCheck)).find(({ id }) => id === productId)?.expectedStock).toBe(5);

    const detail = stockCountQuery(saved.id);
    expect(await queryClient.fetchQuery(detail)).toEqual({
      ...saved, savedBy: null, report: null,
      items: [{
        productId, productName: expect.any(String), quantity: 5, note: "Reserv", revision: 1,
        openingUnitCostMinor: null, openingCostCountId: null, previousCountedAt: null, expectedQuantity: null,
        inferredSales: 0, stockAdjustment: 0, corrections: [],
      }],
    });
    const correction = { id: saved.id, productId, body: { revision: 1, quantity: 4 } };
    const correct = queryClient.getMutationCache().build(queryClient, correctStockCountOptions(queryClient));
    expect(await correct.execute(correction)).toEqual({ id: saved.id });
    expect(await queryClient.fetchQuery(detail)).toMatchObject({
      items: [{ revision: 2, quantity: 4, note: "Reserv", corrections: [{ previousQuantity: 5, correctedAt: expect.any(String) }] }],
    });
    expect(await correctStockCount(correction).catch((error: unknown) => error)).toMatchObject({
      status: 409, code: "STALE_REVISION",
    });
    expect(await saveStockCount({ items: [{ productId, quantity: -1 }] }).catch((error: unknown) => error)).toMatchObject({
      status: 400, code: "INVALID_INPUT",
    });

    access = "denied";
    await expect(saveStockCount({ items })).rejects.toThrow("Bara Klokkylens administratörer");
    access = "renewal-required";
    await expect(saveStockCount({ items })).rejects.toThrow("Förnya den");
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
