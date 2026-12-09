import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import { createApp } from "../app";
import { accessWith, createAccess, localSignInEnabled } from ".";
import { localPath } from "./routes";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const integrationTest = test.skipIf(!client);
afterAll(async () => client?.end());

const localApp = () => createApp(client, accessWith(client, { hub: undefined, localSignIn: true }));

async function signInLocally(app: ReturnType<typeof localApp>, role: string) {
  const response = await app.request("/api/auth/dev/sign-in", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  return { response, headers: cookie ? { cookie } : undefined };
}

integrationTest("local sign-in issues real sessions for the local admin and member", async () => {
  const app = localApp();
  expect(await (await app.request("/api/auth/methods")).json()).toEqual({ hub: false, local: true });

  const admin = await signInLocally(app, "admin");
  expect(admin.response.status).toBe(200);
  expect(await (await app.request("/api/auth/session", { headers: admin.headers })).json())
    .toEqual({ accountId: expect.any(String), name: "Lokal admin", admin: true, renewalRequired: false });
  expect((await app.request("/api/liquor", { headers: admin.headers })).status).toBe(200);

  const member = await signInLocally(app, "member");
  expect(await (await app.request("/api/auth/session", { headers: member.headers })).json())
    .toEqual({ accountId: expect.any(String), name: "Lokal medlem", admin: false, renewalRequired: false });
  expect((await app.request("/api/products/fridge", { headers: member.headers })).status).toBe(200);
  expect((await app.request("/api/liquor", { headers: member.headers })).status).toBe(403);

  expect((await app.request("/api/auth/sign-out", { method: "POST", headers: member.headers })).status).toBe(204);
  expect((await app.request("/api/auth/session", { headers: member.headers })).status).toBe(401);
  expect((await signInLocally(app, "owner")).response.status).toBe(400);
});

integrationTest("local sign-in is absent unless enabled", async () => {
  const app = createApp(client, accessWith(client, { hub: undefined, localSignIn: false }));
  expect(await (await app.request("/api/auth/methods")).json()).toEqual({ hub: false, local: false });
  expect((await signInLocally(app, "admin")).response.status).toBe(404);
  expect((await app.request("/api/auth/sign-in")).status).toBe(503);
  expect((await app.request("/api/products/fridge")).status).toBe(401);
});

test("enables local sign-in only in development against the local database", () => {
  const local = "postgres://klokkylen:development-only@127.0.0.1:5547/klokkylen";
  const opted = { NODE_ENV: "development", KLOKKYLEN_LOCAL_SIGN_IN: "true" };
  expect(localSignInEnabled({ ...opted, DATABASE_URL: local })).toBe(true);
  expect(localSignInEnabled({ ...opted, NODE_ENV: "production", DATABASE_URL: local })).toBe(false);
  expect(localSignInEnabled({ NODE_ENV: "development", DATABASE_URL: local })).toBe(false);
  expect(() => localSignInEnabled({ ...opted, DATABASE_URL: "postgres://klokkylen:x@db.example.com/klokkylen" })).toThrow();
  expect(() => localSignInEnabled({ ...opted, DATABASE_URL: "postgres://klokkylen:x@127.0.0.1/klokkylen_test" })).toThrow();
  expect(() => localSignInEnabled(opted)).toThrow();
});

test("without a database nobody can sign in", async () => {
  const app = createApp(undefined, createAccess(undefined, {}));
  expect((await app.request("/api/auth/session")).status).toBe(401);
  expect((await app.request("/api/products/fridge")).status).toBe(401);
});

test("returns only to a same-origin path after sign-in", () => {
  expect(localPath("/admin/history/events?range=all")).toBe("/admin/history/events?range=all");
  expect(localPath("/admin/products.v2")).toBe("/admin/products.v2");
  for (const unsafe of [undefined, "", "admin", "//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "https://evil.test"]) {
    expect(localPath(unsafe)).toBe("/");
  }
});
