import { afterAll, expect, test } from "bun:test";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { klokkylenRolesClaim } from "./hub-roles";
import { createSessions, pruneExpiredSessions, sessionCookie } from "./sessions";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const integrationTest = test.skipIf(!client);
afterAll(async () => client?.end());

const minute = 60 * 1000;
const adminClaims = { [klokkylenRolesClaim]: ["klokkyl_admin"] };

function setup(userInfo: (accessToken: string, subject: string) => Promise<Record<string, unknown>>) {
  let now = new Date("2026-12-07T12:00:00Z");
  const calls: string[] = [];
  const sessions = createSessions(drizzle({ client: client! }), {
    now: () => now,
    fetchUserInfo: async (accessToken, subject) => {
      calls.push(accessToken);
      return userInfo(accessToken, subject);
    },
  });
  return {
    sessions,
    calls,
    advance: (ms: number) => { now = new Date(now.getTime() + ms); },
    signIn: (admin: boolean, hubTokenLifetimeMs = 60 * minute) => sessions.issue({
      issuer: "https://hub.test",
      subject: crypto.randomUUID(),
      displayName: "Sexmästare",
      hubAccessToken: "hub-token-" + crypto.randomUUID(),
      hubTokenExpiresAt: new Date(now.getTime() + hubTokenLifetimeMs),
      admin,
    }),
  };
}

const headers = (token: string) => new Headers({ cookie: `${sessionCookie(false)}=${token}` });

integrationTest("rechecks the admin claim at most every five minutes", async () => {
  let claims: Record<string, unknown> = adminClaims;
  const t = setup(async () => claims);
  const { token } = await t.signIn(true);

  const viewer = await t.sessions.resolveViewer(headers(token));
  expect(viewer?.name).toBe("Sexmästare");
  expect(await viewer!.adminAccess()).toBe("granted");
  expect(t.calls).toHaveLength(0);

  t.advance(5 * minute + 1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
  expect(t.calls).toHaveLength(1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
  expect(t.calls).toHaveLength(1);

  claims = {};
  t.advance(5 * minute + 1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
  // Availability stays accessible.
  expect(await t.sessions.resolveViewer(headers(token))).not.toBeNull();
});

integrationTest("denies admin work when a due check fails, and retries on the next request", async () => {
  let fail = true;
  const t = setup(async () => {
    if (fail) throw new Error("Hub is down");
    return adminClaims;
  });
  const { token } = await t.signIn(true);
  t.advance(6 * minute);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
  fail = false;
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
});

integrationTest("concurrent requests share a due role check and observe the downgrade", async () => {
  const entered = Promise.withResolvers<void>();
  const claims = Promise.withResolvers<Record<string, unknown>>();
  const t = setup(() => { entered.resolve(); return claims.promise; });
  const { token } = await t.signIn(true);
  t.advance(6 * minute);
  const [first, second] = await Promise.all([
    t.sessions.resolveViewer(headers(token)),
    t.sessions.resolveViewer(headers(token)),
  ]);

  const checks = Promise.all([first!.adminAccess(), second!.adminAccess()]);
  await entered.promise;
  claims.resolve({});
  expect(await checks).toEqual(["denied", "denied"]);
  expect(t.calls).toHaveLength(1);
});

integrationTest("a late result cannot overwrite a newer role check from another process", async () => {
  const entered = Promise.withResolvers<void>();
  const claims = Promise.withResolvers<Record<string, unknown>>();
  const earlier = setup(() => { entered.resolve(); return claims.promise; });
  const later = setup(async () => ({}));
  const { token } = await earlier.signIn(true);
  earlier.advance(6 * minute);
  later.advance(6 * minute + 1);

  const pending = (await earlier.sessions.resolveViewer(headers(token)))!.adminAccess();
  await entered.promise;
  try {
    expect(await (await later.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
  } finally {
    claims.resolve(adminClaims);
  }
  expect(await pending).toBe("denied");
  expect(await (await later.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
});

integrationTest("sign-out during a due role check prevents the stale grant", async () => {
  const entered = Promise.withResolvers<void>();
  const claims = Promise.withResolvers<Record<string, unknown>>();
  const t = setup(() => { entered.resolve(); return claims.promise; });
  const { token } = await t.signIn(true);
  t.advance(6 * minute);

  const pending = (await t.sessions.resolveViewer(headers(token)))!.adminAccess();
  await entered.promise;
  try {
    await t.sessions.end(headers(token));
  } finally {
    claims.resolve(adminClaims);
  }
  expect(await pending).toBe("denied");
});

integrationTest("asks for Hub renewal as soon as the Hub token expires", async () => {
  const t = setup(async () => adminClaims);
  const { token } = await t.signIn(true, 3 * minute);
  t.advance(3 * minute - 1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
  t.advance(1);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("renewal-required");
  expect(t.calls).toHaveLength(0);
});

integrationTest("never grants admin to a member, even when the Hub check is due", async () => {
  const t = setup(async () => adminClaims);
  const { token } = await t.signIn(false);
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("denied");
  t.advance(6 * minute);
  // A member granted the claim since sign-in becomes admin at the next due check.
  expect(await (await t.sessions.resolveViewer(headers(token)))!.adminAccess()).toBe("granted");
});

integrationTest("ends sessions after four hours or on sign-out", async () => {
  const t = setup(async () => adminClaims);
  const first = await t.signIn(false);
  const second = await t.signIn(false);
  expect(first.expiresAt.getTime() - Date.parse("2026-12-07T12:00:00Z")).toBe(240 * minute);

  await t.sessions.end(headers(second.token));
  expect(await t.sessions.resolveViewer(headers(second.token))).toBeNull();

  t.advance(240 * minute - 1);
  expect(await t.sessions.resolveViewer(headers(first.token))).not.toBeNull();
  t.advance(1);
  expect(await t.sessions.resolveViewer(headers(first.token))).toBeNull();
  expect(await t.sessions.resolveViewer(new Headers({ cookie: `${sessionCookie(false)}=forged` }))).toBeNull();
});

integrationTest("keys accounts by issuer and subject and keeps the latest name", async () => {
  const t = setup(async () => adminClaims);
  const identity = { issuer: "https://hub.test", subject: crypto.randomUUID(), hubAccessToken: "x", admin: false };
  const hubTokenExpiresAt = new Date("2026-12-07T13:00:00Z");
  const first = await t.sessions.issue({ ...identity, displayName: "Old", hubTokenExpiresAt });
  const second = await t.sessions.issue({ ...identity, displayName: "New", hubTokenExpiresAt });
  expect(second.accountId).toBe(first.accountId);
  expect((await t.sessions.resolveViewer(headers(first.token)))?.name).toBe("New");
  const other = await t.sessions.issue({ ...identity, issuer: "https://other.test", displayName: null, hubTokenExpiresAt });
  expect(other.accountId).not.toBe(first.accountId);
});

integrationTest("pruning removes expired credentials and preserves unexpired sessions", async () => {
  const db = drizzle({ client: client! });
  const now = new Date("2001-01-01T00:00:00.000Z");
  const sessions = createSessions(db, { now: () => now, fetchUserInfo: async () => ({}) });
  const expired = await sessions.issueLocal("member");
  now.setUTCHours(1);
  const active = await sessions.issueLocal("admin");
  now.setUTCHours(4);
  const result = await pruneExpiredSessions(db, now);
  expect(result.count).toBeGreaterThanOrEqual(1);
  expect(await sessions.resolveViewer(headers(expired.token))).toBeNull();
  expect(await sessions.resolveViewer(headers(active.token))).not.toBeNull();
  expect((await pruneExpiredSessions(db, now)).count).toBe(0);
  await sessions.end(headers(active.token));
});

integrationTest("rejects existing cookies after the configured Hub issuer changes", async () => {
  const original = setup(async () => adminClaims);
  const { token } = await original.signIn(true);
  const sessions = createSessions(drizzle({ client: client! }), {
    now: () => new Date("2026-12-07T12:00:00Z"),
    acceptsIssuer: (issuer) => issuer === "https://new-issuer.test",
    fetchUserInfo: async () => adminClaims,
  });
  expect(await original.sessions.resolveViewer(headers(token))).not.toBeNull();
  expect(await sessions.resolveViewer(headers(token))).toBeNull();
});
