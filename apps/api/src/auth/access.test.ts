import { expect, test } from "bun:test";
import { createApp } from "../app";
import type { AdminAccess, ResolveViewer } from "./viewer";

function appFor(admin: AdminAccess | null) {
  const resolveViewer: ResolveViewer = async () =>
    admin === null ? null : { accountId: null, name: "Test", adminAccess: async () => admin };
  return createApp(undefined, { resolveViewer });
}

const adminPaths = [
  ["GET", "/api/products"],
  ["POST", "/api/products"],
  ["GET", "/api/products/tags"],
  ["GET", "/api/stock-counts"],
  ["POST", "/api/stock-purchases"],
  ["GET", "/api/liquor"],
  ["GET", "/api/valuation"],
  ["GET", "/api/history"],
  ["GET", "/api/history/events/actors"],
] as const;

test("requires sign-in for availability and every admin area", async () => {
  const app = appFor(null);
  for (const [method, path] of [["GET", "/api/products/fridge"], ["GET", "/api/products/fridge?barcode=0012"], ...adminPaths] as const) {
    const response = await app.request(path, { method });
    expect({ path, status: response.status }).toEqual({ path, status: 401 });
    expect(await response.json()).toMatchObject({ code: "SIGN_IN_REQUIRED" });
  }
});

test("lets a signed-in member see availability but nothing else", async () => {
  const app = appFor("denied");
  // Past the access check, the fridge reaches the missing test database.
  const fridge = await app.request("/api/products/fridge");
  expect(fridge.status).toBe(503);
  expect(fridge.headers.get("Cache-Control")).toBe("no-store");
  expect((await app.request("/api/products/fridge?barcode=0012")).status).toBe(503);
  for (const [method, path] of adminPaths) {
    const response = await app.request(path, { method });
    expect({ path, status: response.status }).toEqual({ path, status: 403 });
    expect(await response.json()).toMatchObject({ code: "ADMIN_REQUIRED" });
  }
});

test("asks an admin with an expired Hub token to renew before admin work", async () => {
  const app = appFor("renewal-required");
  expect((await app.request("/api/products/fridge")).status).toBe(503);
  const response = await app.request("/api/liquor");
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "HUB_RENEWAL_REQUIRED" });
});

test("lets an admin through to every admin area", async () => {
  const app = appFor("granted");
  for (const [method, path] of adminPaths) {
    const response = await app.request(path, { method });
    expect({ path, status: response.status }).toEqual({ path, status: 503 });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  }
});

test("keeps the health check public", async () => {
  expect((await appFor(null).request("/api/health")).status).toBe(503);
});

test("fails closed for API paths added later", async () => {
  expect((await appFor(null).request("/api/new-inventory-area")).status).toBe(401);
  expect((await appFor("denied").request("/api/new-inventory-area")).status).toBe(403);
});
