import { afterAll, expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import type { WriteOff } from "@klokkylen/contracts/write-offs";
import { createDatabaseTestApp } from "../../../api/src/auth/test-app";
import { signedInAsAdmin } from "../../../api/src/auth/test-access";
import { catalogueRequest } from "~/catalogue/api";
import { jsonRequest } from "~/shared/api";
import { saveWriteOff, writeOffQuery, writeOffsQuery } from "./api";
import { saveWriteOffOptions } from "./mutations";

const time = "2026-12-09T09:00:00.000Z";
const productId = crypto.randomUUID();
const saved: WriteOff = {
  id: crypto.randomUUID(), kind: "waste", status: "saved", effectiveAt: time, recordedAt: time, reason: "broken",
  accountId: null, savedBy: null, backdatingReason: null, voidedAt: null, voidedBy: null, voidReason: null, note: null,
  lines: [{ id: crypto.randomUUID(), productId, quantity: 2, note: null }],
  movements: [{ productId, bottleId: null, quantity: -2, unitCostMinor: 1000, balanceBefore: 2, balanceAfter: 0, averageCostAfterMinor: 1000 }],
};

test("a malformed successful save keeps the operation key for the retry", async () => {
  const body = { effectiveAt: time, reason: "broken" as const, lines: [{ productId, quantity: 2 }] };
  const fetch = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...saved, reason: "stolen" }, { status: 201 }))
    .mockResolvedValueOnce(Response.json(saved, { status: 201 }));
  try {
    expect(await saveWriteOff("waste", body).catch((error: unknown) => error)).toMatchObject({ status: 502, code: "INVALID_RESPONSE" });
    expect(await saveWriteOff("waste", body)).toEqual(saved);
    const operationKeys = fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"));
    expect(operationKeys).toEqual([expect.any(String), operationKeys[0]]);
  } finally {
    fetch.mockRestore();
  }
});

const { app, available, close } = createDatabaseTestApp(signedInAsAdmin);
afterAll(close);

test.skipIf(!available)("Svinn saved from the browser lists and reads back against the real API", async () => {
  const fetch = spyOn(globalThis, "fetch");
  fetch.mockImplementation(Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(app.request(String(input), init)),
    { preconnect: globalThis.fetch.preconnect },
  ));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    const { id } = await catalogueRequest<{ id: string }>("", jsonRequest("POST", {
      name: "Web write-off " + crypto.randomUUID(), kind: "unit", container: "can", shelf: "beer", barcodes: [],
      initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
    }));
    const purchase = await app.request("/api/stock-purchases", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ effectiveAt: new Date(Date.now() - 600_000).toISOString(), lines: [{ productId: id, quantity: 3, netAmountMinor: 3000 }] }),
    });
    expect(purchase.status).toBe(201);

    const result = await queryClient.getMutationCache().build(queryClient, saveWriteOffOptions(queryClient, "waste")).execute({
      effectiveAt: new Date(Date.now() - 60_000).toISOString(), reason: "spilt", lines: [{ productId: id, quantity: 2 }],
    });
    expect(result).toMatchObject({ kind: "waste", reason: "spilt", movements: [{ quantity: -2, unitCostMinor: 1000, balanceAfter: 1 }] });
    expect(await queryClient.fetchQuery(writeOffQuery("waste", result.id))).toEqual(result);
    expect((await queryClient.fetchQuery(writeOffsQuery("waste"))).some(({ id }) => id === result.id)).toBe(true);
    expect((await queryClient.fetchQuery(writeOffsQuery("representation"))).some(({ id }) => id === result.id)).toBe(false);
  } finally {
    queryClient.clear();
    fetch.mockRestore();
  }
});
