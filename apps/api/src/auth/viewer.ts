import type { MiddlewareHandler } from "hono";
import { signal } from "../telemetry";

/** Whether the signed-in member may do admin work right now. */
export type AdminAccess = "granted" | "denied" | "renewal-required";

/** The signed-in CSK Hub member behind a request. */
export type Viewer = {
  accountId: string | null;
  name: string | null;
  /** Rechecks the Hub claim when the last check is too old. */
  adminAccess(): Promise<AdminAccess>;
};

export type ResolveViewer = (headers: Headers) => Promise<Viewer | null>;

export const signInRequired = { code: "SIGN_IN_REQUIRED", error: "Sign in with CSK Hub." } as const;

export type ViewerEnv = { Variables: { viewer: Viewer } };

/**
 * Requires a signed-in member for every path but `publicPaths`, and admin access for everything
 * but those and `memberPaths`. Paths are full request paths; a trailing `*` matches a prefix.
 */
export function requireAccess(
  resolveViewer: ResolveViewer,
  { publicPaths, memberPaths }: { publicPaths: readonly string[]; memberPaths: readonly string[] },
): MiddlewareHandler<ViewerEnv> {
  const matches = (paths: readonly string[], path: string) =>
    paths.some((entry) => (entry.endsWith("*") ? path.startsWith(entry.slice(0, -1)) : path === entry));
  return async (c, next) => {
    if (matches(publicPaths, c.req.path)) return next();
    c.header("Cache-Control", "no-store");
    const viewer = await resolveViewer(c.req.raw.headers);
    if (!viewer) return c.json(signInRequired, 401);
    c.set("viewer", viewer);
    if (matches(memberPaths, c.req.path)) return next();

    const access = await viewer.adminAccess();
    if (access === "granted") return next();
    if (access === "renewal-required") signal("hub-renewal-required");
    return access === "renewal-required"
      ? c.json({ code: "HUB_RENEWAL_REQUIRED", error: "Renew your CSK Hub sign-in to continue admin work." }, 403)
      : c.json({ code: "ADMIN_REQUIRED", error: "Only Klokkylen admins can do this." }, 403);
  };
}
