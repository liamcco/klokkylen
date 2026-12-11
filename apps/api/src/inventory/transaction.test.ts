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

test.skipIf(!available)("a concurrent void of a count and a backdated Inköp are posted one after the other", async () => {
  const product = await post("/products", {
    name: `Reconciliation ${crypto.randomUUID()}`, kind: "unit", container: "can", shelf: "beer", barcodes: [],
    initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
  });
  expect(product.status).toBe(201);
  const { id: productId } = await product.json() as { id: string };
  const now = Date.now();
  const past = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const opening = await post("/stock-counts", { effectiveAt: past(3), partial: true, items: [{ productId, quantity: 10 }] });
  const closing = await post("/stock-counts", { effectiveAt: past(1), partial: true, items: [{ productId, quantity: 3 }] });
  expect([opening.status, closing.status]).toEqual([201, 201]);
  const { id: openingId } = await opening.json() as StockCount;
  const { id: closingId } = await closing.json() as StockCount;

  const [purchase, voided] = await Promise.all([
    post("/stock-purchases", {
      effectiveAt: past(2), lines: [{ productId, quantity: 5, netAmountMinor: 500 }],
    }),
    post(`/records/${openingId}/void`, { reason: "Counted the wrong drink" }),
  ]);
  expect([purchase.status, voided.status]).toEqual([201, 200]);
  const { id: purchaseId } = await purchase.json() as StockPurchase;
  const { movements } = await (await app.request(`/api/stock-purchases/${purchaseId}`)).json() as StockPurchase;
  expect(movements).toMatchObject([{ productId, quantity: 5, balanceBefore: 0, balanceAfter: 5 }]);
  const count = await (await app.request(`/api/stock-counts/${closingId}`)).json() as StockCount;
  expect(count.items).toMatchObject([{ productId, quantity: 3, expectedQuantity: 5, difference: -2 }]);
});
