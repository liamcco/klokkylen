import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { parse } from "hono/utils/cookie";
import { accounts, sessions } from "../db/schema";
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

export function createSessions(
  db: PostgresJsDatabase,
  { fetchUserInfo, now = () => new Date(), secure = false }: { fetchUserInfo: FetchUserInfo; now?: () => Date; secure?: boolean },
) {
  const cookieName = sessionCookie(secure);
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
      await tx.delete(sessions).where(lte(sessions.expiresAt, signedInAt));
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

  async function resolveViewer(headers: Headers): Promise<Viewer | null> {
    const token = presentedToken(headers);
    if (!token) return null;
    const tokenDigest = digest(token);
    const [session] = await db.select({
      accountId: accounts.id,
      name: accounts.displayName,
      issuer: accounts.issuer,
      subject: accounts.subject,
      hubAccessToken: sessions.hubAccessToken,
      hubTokenExpiresAt: sessions.hubTokenExpiresAt,
      admin: sessions.admin,
      adminCheckedAt: sessions.adminCheckedAt,
    }).from(sessions)
      .innerJoin(accounts, eq(accounts.id, sessions.accountId))
      .where(and(eq(sessions.tokenDigest, tokenDigest), gt(sessions.expiresAt, now())));
    if (!session) return null;

    async function adminAccess(): Promise<AdminAccess> {
      const checkedAt = now();
      if (session!.issuer === localIssuer) return session!.admin ? "granted" : "denied";
      // Admin work stops when the Hub token expires, even inside the five-minute window.
      if (session!.hubTokenExpiresAt <= checkedAt) return session!.admin ? "renewal-required" : "denied";
      if (checkedAt.getTime() - session!.adminCheckedAt.getTime() <= adminCheckIntervalMs) {
        return session!.admin ? "granted" : "denied";
      }

      let admin: boolean;
      try {
        admin = hasKlokkylAdminRole(await fetchUserInfo(session!.hubAccessToken, session!.subject));
      } catch (error) {
        // A failed check denies admin work now and is retried on the next admin request.
        console.error("Could not recheck the Klokkylen admin claim", error);
        return "denied";
      }
      await db.transaction(async (tx) => {
        if (admin) {
          await tx.update(accounts).set({ hasAdminHistory: true })
            .where(and(eq(accounts.id, session!.accountId), eq(accounts.hasAdminHistory, false)));
        }
        await tx.update(sessions).set({ admin, adminCheckedAt: checkedAt }).where(eq(sessions.tokenDigest, tokenDigest));
      });
      return admin ? "granted" : "denied";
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
