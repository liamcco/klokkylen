import { Hono, type Context } from "hono";
import { deleteCookie, getSignedCookie, setCookie, setSignedCookie } from "hono/cookie";
import { signal } from "../telemetry";
import type { HubSignIn } from "./hub";
import type { Sessions } from "./sessions";
import { signInRequired } from "./viewer";

const transactionAgeSeconds = 600;

/** A same-origin path to return to after sign-in. Anything else returns to the fridge. */
export function localPath(value: string | undefined) {
  // Browsers drop tabs and newlines from a Location header, so `/\t/evil.test` would become `//evil.test`.
  return value && /^\/(?![/\\])[^\0-\x1f\x7f\\]*$/.test(value) ? value : "/";
}

function hubFailed(c: Context, returnTo = "/") {
  const search = new URLSearchParams({ hub: "failed" });
  if (returnTo !== "/") search.set("returnTo", returnTo);
  return c.redirect(`/?${search}`, 303);
}

function preventCaching(c: Context) {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
}

export type AuthRouteOptions = {
  sessions: Sessions | undefined;
  hub: HubSignIn | undefined;
  /** Offers `POST /dev/sign-in` for the seeded local identities. */
  localSignIn: boolean;
};

export function authRoutes({ sessions, hub, localSignIn }: AuthRouteOptions) {
  const secure = hub?.secure ?? false;
  const transactionCookie = secure ? "__Host-klokkylen_hub" : "klokkylen_hub";
  const cookie = { path: "/", httpOnly: true, sameSite: "Lax", secure } as const;
  const routes = new Hono();
  routes.use("*", async (c, next) => {
    preventCaching(c);
    await next();
  });

  function startSession(c: Context, session: { token: string; expiresAt: Date }) {
    setCookie(c, sessions!.cookieName, session.token, {
      ...cookie,
      maxAge: Math.floor((session.expiresAt.getTime() - Date.now()) / 1000),
    });
  }

  routes.get("/methods", (c) => c.json({ hub: Boolean(hub && sessions), local: Boolean(localSignIn && sessions) }));

  routes.get("/session", async (c) => {
    const viewer = await sessions?.resolveViewer(c.req.raw.headers);
    if (!viewer) return c.json(signInRequired, 401);
    const access = await viewer.adminAccess();
    if (access === "renewal-required") signal("hub-renewal-required");
    return c.json({ accountId: viewer.accountId, name: viewer.name, admin: access === "granted", renewalRequired: access === "renewal-required" });
  });

  routes.post("/sign-out", async (c) => {
    if (sessions) {
      await sessions.end(c.req.raw.headers);
      deleteCookie(c, sessions.cookieName, cookie);
    }
    return c.body(null, 204);
  });

  if (localSignIn && sessions) {
    routes.post("/dev/sign-in", async (c) => {
      if (c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
        return c.json({ error: "Send a JSON object." }, 400);
      }
      const body: unknown = await c.req.json().catch(() => null);
      const role = body && typeof body === "object" && "role" in body ? body.role : undefined;
      if (role !== "admin" && role !== "member") return c.json({ error: "Choose the admin or member role." }, 400);
      startSession(c, await sessions.issueLocal(role));
      return c.json({ role }, 200);
    });
  }

  if (!hub || !sessions) {
    routes.get("/sign-in", (c) => c.json({ error: "CSK Hub sign-in is not configured." }, 503));
    return routes;
  }

  routes.get("/sign-in", async (c) => {
    const returnTo = localPath(c.req.query("returnTo"));
    try {
      const { authorization, transaction } = await hub.begin();
      const expires = Date.now() + transactionAgeSeconds * 1000;
      await setSignedCookie(
        c,
        transactionCookie,
        [transaction.verifier, transaction.state, transaction.nonce, expires, encodeURIComponent(returnTo)].join("."),
        hub.cookieSecret,
        { ...cookie, maxAge: transactionAgeSeconds },
      );
      return c.redirect(authorization.href, 303);
    } catch {
      signal("hub-start-failed");
      return hubFailed(c, returnTo);
    }
  });

  routes.get("/callback", async (c) => {
    const signed = await getSignedCookie(c, hub.cookieSecret, transactionCookie);
    deleteCookie(c, transactionCookie, cookie);
    // The PKCE values are base64url, so only the trailing return path can contain dots.
    const [verifier, state, nonce, expires, ...returnPath] = signed ? signed.split(".") : [];
    if (!verifier || !state || !nonce || !(Number(expires) > Date.now())) {
      signal("hub-callback-failed");
      return hubFailed(c);
    }

    const returnTo = localPath(decodeURIComponent(returnPath.join(".")));
    const { search, searchParams } = new URL(c.req.url);
    if (searchParams.get("state") !== state || searchParams.has("error")) {
      signal("hub-callback-failed");
      return hubFailed(c, returnTo);
    }

    try {
      const member = await hub.finish(search, { verifier, state, nonce });
      // Renewal replaces the session it renews.
      await sessions.end(c.req.raw.headers);
      startSession(c, await sessions.issue(member));
      signal("hub-sign-in-completed");
      return c.redirect(returnTo, 303);
    } catch {
      signal("hub-callback-failed");
      return hubFailed(c, returnTo);
    }
  });

  return routes;
}
