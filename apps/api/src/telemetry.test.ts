import { expect, test } from "bun:test";
import { createApp } from "./app";
import { authRoutes } from "./auth/routes";
import type { HubSignIn } from "./auth/hub";
import type { Sessions } from "./auth/sessions";
import type { Observe } from "./telemetry";

test("correlates request, database, and Hub outcomes using registered route patterns", async () => {
  const events: Parameters<Observe>[0][] = [];
  const secret = "sensitive-example";
  const hub: HubSignIn = {
    issuer: "https://hub.test", secure: true, cookieSecret: secret,
    begin: async () => { throw new Error(secret); },
    finish: async () => { throw new Error(secret); },
    fetchUserInfo: async () => ({}),
  };
  const app = createApp(undefined, {
    resolveViewer: async () => { throw new Error(secret); },
    authRoutes: authRoutes({ hub, sessions: {} as Sessions, localSignIn: false }),
    observe: (event) => events.push(event),
  });

  const [health, signIn, failed] = await Promise.all([
    app.request(`/api/health?token=${secret}`),
    app.request(`/api/auth/sign-in?token=${secret}`, { headers: { "X-Request-ID": secret } }),
    app.request(`/api/products/${secret}`, { method: "PUT", body: secret }),
  ]);
  const ids = [health, signIn, failed].map((response) => response.headers.get("X-Request-ID"));
  expect(ids.every(Boolean)).toBe(true);
  expect(new Set(ids).size).toBe(3);
  expect(events).toEqual(expect.arrayContaining([
    { event: "database-unconfigured", requestId: ids[0] },
    { event: "hub-start-failed", requestId: ids[1] },
    expect.objectContaining({ event: "request", requestId: ids[1], status: 303, route: "/api/auth/sign-in" }),
    expect.objectContaining({ event: "request", requestId: ids[2], status: 500, route: "/api/products/*", durationMs: expect.any(Number) }),
  ]));
  expect(JSON.stringify(events)).not.toContain(secret);
  expect(await failed.text()).not.toContain(secret);
});
