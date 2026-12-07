import { queryOptions } from "@tanstack/react-query";

export type Session = { name: string | null; admin: boolean; renewalRequired: boolean };
export type SignInMethods = { hub: boolean; local: boolean };

/** The signed-in member, or null when nobody is signed in. */
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async ({ signal }): Promise<Session | null> => {
    const response = await fetch("/api/auth/session", { signal });
    if (response.status === 401) return null;
    if (!response.ok) throw new Error("Det gick inte att läsa inloggningen. Försök igen.");
    return response.json();
  },
  staleTime: 60_000,
});

export const signInMethodsQuery = queryOptions({
  queryKey: ["sign-in-methods"],
  queryFn: async ({ signal }): Promise<SignInMethods> => {
    const response = await fetch("/api/auth/methods", { signal });
    if (!response.ok) throw new Error("Det gick inte att nå Klokkylen. Försök igen.");
    return response.json();
  },
  staleTime: Infinity,
});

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

export async function signOut() {
  await fetch("/api/auth/sign-out", { method: "POST" });
}
