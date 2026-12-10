import { afterAll, expect, test } from "bun:test";
import type { StockCount } from "@klokkylen/contracts/stock-counts";
import type { StockPurchase } from "@klokkylen/contracts/stock-purchases";
import { createDatabaseTestApp } from "../auth/test-app";
import { signedInAsAdmin } from "../auth/test-access";

const { app, available, close } = createDatabaseTestApp(signedInAsAdmin);
afterAll(close);

function post(path: string, body: object) {
  return app.request(`/api${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

test.skipIf(!available)("a concurrent count correction and stock purchase are reconciled in write order", async () => {
  const product = await post("/products", {
    name: `Reconciliation ${crypto.randomUUID()}`, kind: "unit", container: "can", shelf: "beer", barcodes: [],
    initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
  });
  expect(product.status).toBe(201);
  const { id: productId } = await product.json() as { id: string };
  const now = Date.now();
  const past = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const opening = await post("/stock-counts", { countedAt: past(3), items: [{ productId, quantity: 10 }] });
  const closing = await post("/stock-counts", { countedAt: past(1), items: [{ productId, quantity: 3 }] });
  expect([opening.status, closing.status]).toEqual([201, 201]);
  const { id: openingId } = await opening.json() as StockCount;
  const { id: closingId } = await closing.json() as StockCount;

  const [purchase, correction] = await Promise.all([
    post("/stock-purchases", {
      arrivedAt: past(2), lines: [{ productId, quantity: 5, netAmountMinor: 500 }],
    }),
    post(`/stock-counts/${openingId}/items/${productId}/corrections`, { quantity: 7, revision: 1 }),
  ]);
  expect([purchase.status, correction.status]).toEqual([201, 201]);
  const { id: purchaseId } = await purchase.json() as StockPurchase;
  const receipt = await (await app.request(`/api/stock-purchases/${purchaseId}`)).json() as StockPurchase;
  const snapshot = receipt.audit[0]?.previousInventory.counts.find(({ countId }) => countId === closingId);
  // The purchase can go first or second. Its values and count discrepancies must use that same starting state.
  expect([7, 10]).toContain(snapshot?.expectedQuantity ?? 0);
  expect(snapshot?.inferredSales).toBe(snapshot!.expectedQuantity! - 3);
  expect(receipt.audit[0]?.previousInventory.values).toContainEqual(expect.objectContaining({
    quantity: snapshot!.expectedQuantity, at: expect.stringContaining(past(2).slice(0, 10)),
  }));
  const count = await (await app.request(`/api/stock-counts/${closingId}`)).json() as StockCount;
  expect(count.items).toMatchObject([{ productId, quantity: 3, expectedQuantity: 12, inferredSales: 9 }]);
});
