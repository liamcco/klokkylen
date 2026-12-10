import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt, lte, sql, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { parse } from "hono/utils/cookie";
import { accounts, sessions } from "../db/schema";
import { signal } from "../telemetry";
import { hasKlokkylAdminRole } from "./hub-roles";
import type { AdminAccess, Viewer } from "./viewer";

export const sessionLifetimeMs = 4 * 60 * 60 * 1000;
const adminCheckIntervalMs = 5 * 60 * 1000;

/** Accounts for local development sign-in. Their role is fixed, so no Hub check applies. */
export const localIssuer = "klokkylen:local-development";
const localNames = { admin: "Lokal admin", member: "Lokal medlem" } as const;

export const sessionCookie = (secure: boolean) => (secure ? "__Host-klokkylen_session" : "klokkylen_session");

export type FetchUserInfo = (accessToken: string, subject: string) => Promise<Record<string, unknown>>;

export type SignedInMember = {
  issuer: string;
  subject: string;
  displayName: string | null;
  hubAccessToken: string;
  hubTokenExpiresAt: Date;
  /** Whether the UserInfo read at sign-in carried the admin claim. */
  admin: boolean;
};

/** Stored form of a session token. Raw tokens are never persisted. */
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export function pruneExpiredSessions(db: PostgresJsDatabase, through: Date | SQL = sql`statement_timestamp()`) {
  return db.delete(sessions).where(lte(sessions.expiresAt, through));
}

export function createSessions(
  db: PostgresJsDatabase,
  { fetchUserInfo, now = () => new Date(), secure = false, acceptsIssuer = () => true }: {
    fetchUserInfo: FetchUserInfo; now?: () => Date; secure?: boolean; acceptsIssuer?: (issuer: string) => boolean;
  },
) {
  const cookieName = sessionCookie(secure);
  const roleChecks = new Map<string, Promise<AdminAccess>>();
  const presentedToken = (headers: Headers) => {
    const token = parse(headers.get("cookie") ?? "", cookieName)[cookieName];
    return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  };

  async function issue(member: SignedInMember) {
    const signedInAt = now();
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(signedInAt.getTime() + sessionLifetimeMs);
    const accountId = await db.transaction(async (tx) => {
      const [account] = await tx.insert(accounts)
        .values({
          issuer: member.issuer, subject: member.subject, displayName: member.displayName, hasAdminHistory: member.admin,
        })
        .onConflictDoUpdate({
          target: [accounts.issuer, accounts.subject],
          set: { displayName: member.displayName, ...(member.admin && { hasAdminHistory: true }) },
        })
        .returning({ id: accounts.id });
      await pruneExpiredSessions(tx, signedInAt);
      await tx.insert(sessions).values({
        tokenDigest: digest(token),
        accountId: account!.id,
        expiresAt,
        hubAccessToken: member.hubAccessToken,
        hubTokenExpiresAt: member.hubTokenExpiresAt,
        admin: member.admin,
        adminCheckedAt: signedInAt,
      });
      return account!.id;
    });
    return { token, expiresAt, accountId };
  }

  async function findSession(tokenDigest: string, reader = db) {
    const [session] = await reader.select({
      accountId: accounts.id,
      name: accounts.displayName,
      issuer: accounts.issuer,
      subject: accounts.subject,
      hubAccessToken: sessions.hubAccessToken,
      hubTokenExpiresAt: sessions.hubTokenExpiresAt,
      admin: sessions.admin,
      adminCheckedAt: sessions.adminCheckedAt,
      expiresAt: sessions.expiresAt,
    }).from(sessions)
      .innerJoin(accounts, eq(accounts.id, sessions.accountId))
      .where(and(eq(sessions.tokenDigest, tokenDigest), gt(sessions.expiresAt, now())));
    return session && acceptsIssuer(session.issuer) ? session : undefined;
  }

  function cachedRole(session: Awaited<ReturnType<typeof findSession>> | undefined, at: Date): AdminAccess | undefined {
    if (!session || session.expiresAt <= at) return "denied";
    if (session.issuer === localIssuer) return session.admin ? "granted" : "denied";
    if (session.hubTokenExpiresAt <= at) return session.admin ? "renewal-required" : "denied";
    if (at.getTime() - session.adminCheckedAt.getTime() <= adminCheckIntervalMs) {
      return session.admin ? "granted" : "denied";
    }
  }

  async function recheckRole(tokenDigest: string): Promise<AdminAccess> {
    const session = await findSession(tokenDigest);
    if (!session) return "denied";
    const startedAt = now();
    const cached = cachedRole(session, startedAt);
    if (cached) return cached;

    let admin: boolean;
    try {
      admin = hasKlokkylAdminRole(await fetchUserInfo(session.hubAccessToken, session.subject));
      signal("hub-role-recheck-completed");
    } catch {
      // A failed check denies admin work now and is retried on the next admin request.
      signal("hub-role-recheck-failed");
      return "denied";
    }

    return db.transaction(async (tx) => {
      // Sign-in also writes the account before its sessions.
      if (admin) {
        await tx.update(accounts).set({ hasAdminHistory: true })
          .where(and(eq(accounts.id, session.accountId), eq(accounts.hasAdminHistory, false)));
      }
      const checkedAt = now();
      // Another process may have completed a newer check or ended this session during UserInfo.
      const [saved] = await tx.update(sessions).set({ admin, adminCheckedAt: startedAt }).where(and(
        eq(sessions.tokenDigest, tokenDigest),
        gt(sessions.expiresAt, checkedAt),
        lt(sessions.adminCheckedAt, startedAt),
      )).returning({ expiresAt: sessions.expiresAt });
      if (!saved) return cachedRole(await findSession(tokenDigest, tx), now()) ?? "denied";
      return cachedRole({ ...session, admin, adminCheckedAt: startedAt }, now()) ?? "denied";
    });
  }

  async function resolveViewer(headers: Headers): Promise<Viewer | null> {
    const token = presentedToken(headers);
    if (!token) return null;
    const tokenDigest = digest(token);
    const session = await findSession(tokenDigest);
    if (!session) return null;

    async function adminAccess(): Promise<AdminAccess> {
      const cached = cachedRole(session, now());
      if (cached) return cached;
      let check = roleChecks.get(tokenDigest);
      if (!check) {
        check = recheckRole(tokenDigest).finally(() => roleChecks.delete(tokenDigest));
        roleChecks.set(tokenDigest, check);
      }
      return check;
    }

    return { accountId: session.accountId, name: session.name, adminAccess };
  }

  /** Signs in as a seeded local identity. Only offered in local development. */
  function issueLocal(role: "admin" | "member") {
    return issue({
      issuer: localIssuer,
      subject: role,
      displayName: localNames[role],
      hubAccessToken: "",
      hubTokenExpiresAt: new Date(0),
      admin: role === "admin",
    });
  }

  async function end(headers: Headers) {
    const token = presentedToken(headers);
    if (token) await db.delete(sessions).where(eq(sessions.tokenDigest, digest(token)));
  }

  return { issue, issueLocal, resolveViewer, end, cookieName };
}

export type Sessions = ReturnType<typeof createSessions>;
