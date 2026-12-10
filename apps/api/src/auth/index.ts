import { drizzle } from "drizzle-orm/postgres-js";
import type postgres from "postgres";
import type { AppOptions } from "../app";
import { createHubSignIn, readHubConfig, type HubSignIn } from "./hub";
import { authRoutes } from "./routes";
import { createSessions, localIssuer } from "./sessions";

/** Local sign-in writes sessions only to the local development database from `.env.example`. */
export function requireLocalDatabase(databaseUrl: string | undefined) {
  const target = new URL(databaseUrl ?? "invalid:");
  if (
    !["postgres:", "postgresql:"].includes(target.protocol)
    || !["127.0.0.1", "localhost"].includes(target.hostname)
    || target.username !== "klokkylen"
    || target.pathname !== "/klokkylen"
    || target.search
    || target.hash
  ) {
    throw new Error("Local sign-in requires the local klokkylen development database");
  }
}

/** Opt-in with `NODE_ENV=development` and `KLOKKYLEN_LOCAL_SIGN_IN=true`. */
export function localSignInEnabled(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV !== "development" || env.KLOKKYLEN_LOCAL_SIGN_IN !== "true") return false;
  requireLocalDatabase(env.DATABASE_URL);
  return true;
}

/** How requests are signed in: CSK Hub when its Login Client is configured, and local sign-in when enabled. */
export function createAccess(client: ReturnType<typeof postgres> | undefined, env: NodeJS.ProcessEnv): AppOptions {
  const hub = readHubConfig(env);
  return accessWith(client, { hub: hub && createHubSignIn(hub), localSignIn: localSignInEnabled(env) });
}

export function accessWith(
  client: ReturnType<typeof postgres> | undefined,
  { hub, localSignIn }: { hub: HubSignIn | undefined; localSignIn: boolean },
): AppOptions {
  const sessions = client
    ? createSessions(drizzle({ client }), {
      fetchUserInfo: hub?.fetchUserInfo ?? (async () => { throw new Error("CSK Hub sign-in is not configured"); }),
      secure: hub?.secure ?? false,
      acceptsIssuer: (issuer) => issuer === hub?.issuer || (localSignIn && issuer === localIssuer),
    })
    : undefined;
  return {
    resolveViewer: sessions?.resolveViewer ?? (async () => null),
    authRoutes: authRoutes({ sessions, hub, localSignIn }),
  };
}
