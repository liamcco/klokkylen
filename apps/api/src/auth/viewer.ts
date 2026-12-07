import type { MiddlewareHandler } from "hono";

/** Whether the signed-in member may do admin work right now. */
export type AdminAccess = "granted" | "denied" | "renewal-required";

/** The signed-in CSK Hub member behind a request. */
export type Viewer = {
  name: string | null;
  /** Rechecks the Hub claim when the last check is too old. */
  adminAccess(): Promise<AdminAccess>;
};

export type ResolveViewer = (headers: Headers) => Promise<Viewer | null>;

export type ViewerEnv = { Variables: { viewer: Viewer } };

/** Requires a signed-in member, and admin access for everything but `memberPaths`. */
export function requireAccess(resolveViewer: ResolveViewer, memberPaths: readonly string[]): MiddlewareHandler<ViewerEnv> {
  return async (c, next) => {
    const viewer = await resolveViewer(c.req.raw.headers);
    if (!viewer) {
      c.header("Cache-Control", "no-store");
      return c.json({ code: "SIGN_IN_REQUIRED", error: "Sign in with CSK Hub." }, 401);
    }
    c.set("viewer", viewer);
    if (memberPaths.includes(c.req.path)) return next();

    const access = await viewer.adminAccess();
    if (access === "granted") return next();
    c.header("Cache-Control", "no-store");
    return access === "renewal-required"
      ? c.json({ code: "HUB_RENEWAL_REQUIRED", error: "Renew your CSK Hub sign-in to continue admin work." }, 403)
      : c.json({ code: "ADMIN_REQUIRED", error: "Only Klokkylen admins can do this." }, 403);
  };
}
