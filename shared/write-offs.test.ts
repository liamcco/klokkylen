import { expect, test } from "bun:test";
import { isWriteOff, parseWriteOffBody } from "./write-off-wire";

const productId = "7b3e2a10-0000-4000-8000-000000000001";
const body = { effectiveAt: "2026-01-02T10:00:00Z", lines: [{ productId, quantity: 2 }] };

test("Svinn requires a reason category and Representation refuses one", () => {
  expect(parseWriteOffBody("waste", body)).toMatchObject({ error: expect.any(String) });
  expect(parseWriteOffBody("waste", { ...body, reason: "stolen" })).toMatchObject({ error: expect.any(String) });
  expect(parseWriteOffBody("waste", { ...body, reason: "spilt" })).toMatchObject({ value: { reason: "spilt" } });
  expect(parseWriteOffBody("representation", body)).toMatchObject({ value: { reason: null } });
  expect(parseWriteOffBody("representation", { ...body, reason: "broken" })).toMatchObject({ error: expect.any(String) });
});

test("lines need a registered drink ID and a whole positive quantity", () => {
  const line = (change: object) => ({ ...body, reason: "broken", lines: [{ productId, quantity: 1, ...change }] });
  expect(parseWriteOffBody("waste", line({ quantity: 0 }))).toMatchObject({ error: expect.any(String) });
  expect(parseWriteOffBody("waste", line({ quantity: 1.5 }))).toMatchObject({ error: expect.any(String) });
  expect(parseWriteOffBody("waste", line({ productId: "nope" }))).toMatchObject({ status: 404 });
  expect(parseWriteOffBody("waste", { ...body, reason: "broken", lines: [] })).toMatchObject({ error: expect.any(String) });
});

test("a malformed response is not a write-off", () => {
  expect(isWriteOff({ id: productId, kind: "waste" })).toBe(false);
  expect(isWriteOff(null)).toBe(false);
});
