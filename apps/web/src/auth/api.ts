import { isCancelledError, queryOptions, type QueryClient } from "@tanstack/react-query";
import { ApiError, cancelPrivateRequests, subscribeToAccessRefusals } from "~/shared/api";

export type Session = { accountId: string; name: string | null; admin: boolean; renewalRequired: boolean };
export type SignInMethods = { hub: boolean; local: boolean };

/** The signed-in member, or null when nobody is signed in. */
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async ({ signal, client }): Promise<Session | null> => {
    const response = await fetch("/api/auth/session", { signal });
    if (!response.ok && response.status !== 401) {
      throw new ApiError("Det gick inte att läsa inloggningen. Försök igen.", response.status);
    }
    const session: Session | null = response.status === 401 ? null : await response.json();
    signal.throwIfAborted();
    await clearPreviousScope(client, session);
    return session;
  },
  staleTime: 60_000,
  refetchOnWindowFocus: "always",
});

export const signInMethodsQuery = queryOptions({
  queryKey: ["sign-in-methods"],
  queryFn: async ({ signal }): Promise<SignInMethods> => {
    const response = await fetch("/api/auth/methods", { signal });
    if (!response.ok) throw new ApiError("Det gick inte att nå Klokkylen. Försök igen.", response.status);
    return response.json();
  },
  staleTime: Infinity,
});

export function sameSessionScope(previous: Session | null | undefined, next: Session | null | undefined) {
  return previous?.accountId === next?.accountId && previous?.admin === next?.admin
    && previous?.renewalRequired === next?.renewalRequired;
}

async function clearPreviousScope(client: QueryClient, next: Session | null) {
  const previous = client.getQueryData(sessionQuery.queryKey);
  if (previous === undefined || sameSessionScope(previous, next)) return;

  const privateQueries = { predicate: ({ queryKey: [key] }: { queryKey: readonly unknown[] }) =>
    key !== sessionQuery.queryKey[0] && key !== signInMethodsQuery.queryKey[0] };
  cancelPrivateRequests();
  await client.cancelQueries(privateQueries, { silent: true });
  client.removeQueries(privateQueries);
  client.getMutationCache().clear();
}

export function watchSessionAccess(client: QueryClient) {
  return subscribeToAccessRefusals((code) => {
    const previous = client.getQueryData(sessionQuery.queryKey);
    if (!previous) return;

    void client.fetchQuery({ ...sessionQuery, staleTime: 0, retry: false }).catch(async (error: unknown) => {
      if (isCancelledError(error) || client.getQueryData(sessionQuery.queryKey) !== previous) return;
      const session = code === "SIGN_IN_REQUIRED" ? null : {
        ...previous, admin: false, renewalRequired: code === "HUB_RENEWAL_REQUIRED",
      };
      await clearPreviousScope(client, session);
      if (client.getQueryData(sessionQuery.queryKey) === previous) client.setQueryData(sessionQuery.queryKey, session);
    });
  });
}

export function hubSignInHref(returnTo: string) {
  return "/api/auth/sign-in?" + new URLSearchParams({ returnTo });
}

export async function signInLocally(role: "admin" | "member") {
  const response = await fetch("/api/auth/dev/sign-in", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
  if (!response.ok) throw new Error("Det gick inte att logga in lokalt.");
}

export async function signOut(client: QueryClient) {
  const message = "Det gick inte att logga ut. Försök igen.";
  const response = await fetch("/api/auth/sign-out", { method: "POST" }).catch((cause: unknown) => {
    throw new Error(message, { cause });
  });
  if (!response.ok) throw new ApiError(message, response.status);

  await client.cancelQueries({ queryKey: sessionQuery.queryKey, exact: true });
  await clearPreviousScope(client, null);
  client.setQueryData(sessionQuery.queryKey, null);
}
