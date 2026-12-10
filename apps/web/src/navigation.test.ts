import { expect, spyOn, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { stockPurchaseQuery } from "./stock-purchases/api";

const admin = { accountId: "test-admin", name: "Test admin", admin: true, renewalRequired: false };
const testRecordId = "b5706cbc-475d-441b-8a8c-a8fc296078d6";
const testStockPurchase = {
  id: testRecordId, status: "saved", effectiveAt: "2026-12-09T09:00:00.000Z", recordedAt: "2026-12-09T09:00:00.000Z", supplier: null,
  accountId: null, savedBy: null, backdatingReason: null, voidedAt: null, voidedBy: null, voidReason: null,
  receiptTotalMinor: null, pantMinor: null, returnedPantMinor: 0, note: null, lines: [], movements: [],
};

function navigation(path: string, session = admin) {
  const requests: string[] = [];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const history = createMemoryHistory({ initialEntries: [path] });
  const router = createRouter({ routeTree, history, isServer: false, origin: "https://klokkylen.test", context: { queryClient: client }, defaultPreloadStaleTime: 0 });
  const fetch = spyOn(globalThis, "fetch");
  fetch.mockImplementation(Object.assign(
    async (input: RequestInfo | URL) => {
      const path = String(input);
      requests.push(path);
      return Response.json(path === "/api/auth/session" ? session : path === `/api/stock-purchases/${testRecordId}` ? testStockPurchase : []);
    },
    { preconnect: globalThis.fetch.preconnect },
  ));
  return {
    requests,
    router,
    client,
    navigate: (to: string) => { history.push(to); return router.load(); },
    close: () => { client.clear(); fetch.mockRestore(); history.destroy(); },
  };
}

test("cold navigation loads each page's data once and warm navigation reuses it", async () => {
  const { requests, router, navigate, close } = navigation("/");
  try {
    await router.load();
    expect(requests.splice(0)).toEqual(["/api/auth/session", "/api/liquor", "/api/products/fridge"]);
    await navigate("/admin/stock-records");
    expect(requests.splice(0)).toEqual(["/api/stock-counts", "/api/stock-purchases"]);
    await navigate("/admin/inventory?range=30");
    expect(requests.splice(0).sort()).toEqual(["/api/history?range=30", "/api/valuation"]);
    await navigate("/admin/events?range=all");
    expect(requests.splice(0)).toEqual(["/api/history/events?range=all"]);
    await navigate("/admin/shopping-list");
    expect(requests.splice(0)).toEqual(["/api/shopping-list"]);
    await navigate("/");
    await navigate("/admin/stock-records");
    await navigate("/admin/inventory?range=30");
    await navigate("/admin/events?range=all");
    expect(requests).toEqual([]);
  } finally {
    close();
  }
});

test("a deep-linked Stock purchase loads the exact record and its catalogue in the loader", async () => {
  const params = new URLSearchParams({ record: JSON.stringify({ kind: "stock-purchase", id: testRecordId }) });
  const { requests, router, client, close } = navigation(`/admin/stock-records?${params}`);
  try {
    await router.load();
    expect(requests.sort()).toEqual([
      "/api/auth/session", "/api/products", "/api/stock-counts", "/api/stock-purchases", `/api/stock-purchases/${testRecordId}`,
    ]);
    const detail = new QueryObserver(client, stockPurchaseQuery(testRecordId));
    const unsubscribe = detail.subscribe(() => {});
    expect(requests).toHaveLength(5);
    unsubscribe();
  } finally {
    close();
  }
});
