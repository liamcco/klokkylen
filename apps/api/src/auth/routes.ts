import { Hono, type Context } from "hono";
import { deleteCookie, getSignedCookie, setCookie, setSignedCookie } from "hono/cookie";
import type { HubSignIn } from "./hub";
import type { Sessions } from "./sessions";

const transactionAgeSeconds = 600;

/** A same-origin path to return to after sign-in. Anything else returns to the fridge. */
export function localPath(value: string | undefined) {
  return value && /^\/(?![/\\])/.test(value) ? value : "/";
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

const signInRequired = { code: "SIGN_IN_REQUIRED", error: "Sign in with CSK Hub." } as const;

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
    return c.json({ name: viewer.name, admin: access === "granted", renewalRequired: access === "renewal-required" });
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
    try {
      const { authorization, transaction } = await hub.begin();
      const expires = Date.now() + transactionAgeSeconds * 1000;
      const returnTo = encodeURIComponent(localPath(c.req.query("returnTo")));
      await setSignedCookie(
        c,
        transactionCookie,
        [transaction.verifier, transaction.state, transaction.nonce, expires, returnTo].join("."),
        hub.cookieSecret,
        { ...cookie, maxAge: transactionAgeSeconds },
      );
      return c.redirect(authorization.href, 303);
    } catch (error) {
      console.error("Could not start CSK Hub sign-in", error);
      return c.redirect("/?hub=failed", 303);
    }
  });

  routes.get("/callback", async (c) => {
    const signed = await getSignedCookie(c, hub.cookieSecret, transactionCookie);
    deleteCookie(c, transactionCookie, cookie);
    const [verifier, state, nonce, expires, returnTo] = signed ? signed.split(".") : [];
    if (!verifier || !state || !nonce || !(Number(expires) > Date.now())) return c.redirect("/?hub=failed", 303);

    const { search, searchParams } = new URL(c.req.url);
    if (searchParams.get("state") !== state || searchParams.has("error")) return c.redirect("/?hub=failed", 303);

    try {
      const member = await hub.finish(search, { verifier, state, nonce });
      // Renewal replaces the session it renews.
      await sessions.end(c.req.raw.headers);
      startSession(c, await sessions.issue(member));
      return c.redirect(localPath(decodeURIComponent(returnTo ?? "")), 303);
    } catch (error) {
      console.error("Could not complete CSK Hub sign-in", error);
      return c.redirect("/?hub=failed", 303);
    }
  });

  return routes;
}
