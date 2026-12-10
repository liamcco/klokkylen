import * as oidc from "openid-client";
import { hasKlokkylAdminRole } from "./hub-roles";
import type { FetchUserInfo, SignedInMember } from "./sessions";

export const hubCallbackPath = "/api/auth/callback";

/** Reads the CSK Hub Login Client settings. Undefined when none are set. */
export function readHubConfig(env: NodeJS.ProcessEnv) {
  const { KLOKKYLEN_HUB_ISSUER, KLOKKYLEN_HUB_CLIENT_ID, KLOKKYLEN_HUB_CLIENT_SECRET, KLOKKYLEN_ORIGIN } = env;
  if (![KLOKKYLEN_HUB_ISSUER, KLOKKYLEN_HUB_CLIENT_ID, KLOKKYLEN_HUB_CLIENT_SECRET].some(Boolean)) return undefined;
  if (!KLOKKYLEN_HUB_ISSUER || !KLOKKYLEN_HUB_CLIENT_ID || !KLOKKYLEN_HUB_CLIENT_SECRET || !KLOKKYLEN_ORIGIN) {
    // A Vercel Preview with partial settings runs without Hub sign-in, as in CSK Bookie.
    if (env.VERCEL_ENV === "preview") return undefined;
    throw new Error("Set KLOKKYLEN_HUB_ISSUER, KLOKKYLEN_HUB_CLIENT_ID, KLOKKYLEN_HUB_CLIENT_SECRET and KLOKKYLEN_ORIGIN together");
  }

  const issuer = new URL(KLOKKYLEN_HUB_ISSUER);
  const origin = new URL(KLOKKYLEN_ORIGIN);
  const localOrigin = env.NODE_ENV === "development" && origin.protocol === "http:"
    && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (
    issuer.protocol !== "https:" || issuer.username || issuer.password || issuer.search || issuer.hash
    || (origin.protocol !== "https:" && !localOrigin) || origin.href !== `${origin.origin}/`
  ) {
    throw new Error("Use an HTTPS Hub issuer and an HTTPS Klokkylen origin without a path");
  }
  return {
    issuer,
    expectedIssuer: KLOKKYLEN_HUB_ISSUER,
    origin,
    clientId: KLOKKYLEN_HUB_CLIENT_ID,
    clientSecret: KLOKKYLEN_HUB_CLIENT_SECRET,
  };
}

export type HubConfig = NonNullable<ReturnType<typeof readHubConfig>>;
export type SignInTransaction = { verifier: string; state: string; nonce: string };

export function createHubSignIn(settings: HubConfig) {
  const redirectUri = new URL(hubCallbackPath, settings.origin).href;
  let discovery: Promise<oidc.Configuration> | undefined;

  function discover() {
    discovery ??= oidc.discovery(
      settings.issuer,
      settings.clientId,
      { token_endpoint_auth_method: "client_secret_basic" },
      oidc.ClientSecretBasic(settings.clientSecret),
      { timeout: 10, execute: [oidc.enableNonRepudiationChecks] },
    ).then((config) => {
      if (config.serverMetadata().issuer !== settings.expectedIssuer) throw new Error("CSK Hub discovery issuer mismatch");
      return config;
    }).catch((error: unknown) => {
      discovery = undefined;
      throw error;
    });
    return discovery;
  }

  async function begin() {
    const config = await discover();
    const transaction: SignInTransaction = {
      verifier: oidc.randomPKCECodeVerifier(),
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
    };
    const authorization = oidc.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: "openid profile",
      code_challenge: await oidc.calculatePKCECodeChallenge(transaction.verifier),
      code_challenge_method: "S256",
      state: transaction.state,
      nonce: transaction.nonce,
    });
    return { authorization, transaction };
  }

  async function finish(search: string, transaction: SignInTransaction): Promise<SignedInMember> {
    const callback = new URL(redirectUri);
    callback.search = search;
    const config = await discover();
    const tokens = await oidc.authorizationCodeGrant(config, callback, {
      pkceCodeVerifier: transaction.verifier,
      expectedState: transaction.state,
      expectedNonce: transaction.nonce,
    });
    const claims = tokens.claims();
    if (!claims?.sub) throw new Error("Missing Hub subject");
    const profile = await oidc.fetchUserInfo(config, tokens.access_token, claims.sub);
    return {
      issuer: claims.iss,
      subject: claims.sub,
      displayName: typeof profile.name === "string" ? profile.name.trim() || null : null,
      hubAccessToken: tokens.access_token,
      // Without a stated lifetime, admin work needs renewal once the sign-in check is due again.
      hubTokenExpiresAt: new Date(Date.now() + (tokens.expiresIn() ?? 0) * 1000),
      admin: hasKlokkylAdminRole(profile),
    };
  }

  const fetchUserInfo: FetchUserInfo = async (accessToken, subject) =>
    oidc.fetchUserInfo(await discover(), accessToken, subject);

  return {
    begin, finish, fetchUserInfo, issuer: settings.expectedIssuer,
    secure: settings.origin.protocol === "https:", cookieSecret: settings.clientSecret,
  };
}

export type HubSignIn = ReturnType<typeof createHubSignIn>;
