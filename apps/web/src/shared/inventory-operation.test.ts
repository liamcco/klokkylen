import { expect, test } from "bun:test";
import { submitInventoryOperation } from "./inventory-operation";

test("an interrupted write reuses its key until success, then allows an intentional repeat", async () => {
  const scope = `/stock-purchases/${crypto.randomUUID()}`;
  const body = { quantity: 4 };
  const keys: (string | null)[] = [];
  const send = (request: RequestInit) => {
    keys.push(new Headers(request.headers).get("Idempotency-Key"));
    return keys.length === 1 ? Promise.reject(new TypeError("connection lost")) : Promise.resolve({ id: "saved" });
  };

  await expect(submitInventoryOperation(scope, body, send)).rejects.toThrow("connection lost");
  expect(await submitInventoryOperation(scope, body, send)).toEqual({ id: "saved" });
  expect(await submitInventoryOperation(scope, body, send)).toEqual({ id: "saved" });
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});
