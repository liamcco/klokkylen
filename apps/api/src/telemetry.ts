import { AsyncLocalStorage } from "node:async_hooks";
import type { MiddlewareHandler } from "hono";
import { matchedRoutes, routePath } from "hono/route";

type Signal =
  | "database-ready" | "database-schema-missing" | "database-query-failed" | "database-unconfigured"
  | "hub-renewal-required" | "hub-start-failed" | "hub-callback-failed" | "hub-sign-in-completed"
  | "hub-role-recheck-failed" | "hub-role-recheck-completed";

type Event = { requestId: string } & (
  { event: "request"; method: string; route: string; status: number; durationMs: number }
  | { event: Signal }
);

export type Observe = (event: Event) => void;

const observation = new AsyncLocalStorage<{ requestId: string; observe: Observe }>();
const httpMethods = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

export function signal(event: Signal) {
  const request = observation.getStore();
  request?.observe({ event, requestId: request.requestId });
}

export function observeRequests(observe: Observe): MiddlewareHandler {
  return async (c, next) => {
    const requestId = crypto.randomUUID();
    const start = performance.now();
    c.header("X-Request-ID", requestId);
    await observation.run({ requestId, observe }, next);
    c.header("X-Request-ID", requestId);
    observe({
      event: "request", requestId, method: httpMethods.has(c.req.method) ? c.req.method : "OTHER",
      // Registered route patterns contain no request parameters, search strings or credentials.
      route: matchedRoutes(c).filter(({ path }) => !path.endsWith("*")).at(-1)?.path ?? routePath(c, -1) ?? "unmatched",
      status: c.res.status,
      durationMs: Math.round(performance.now() - start),
    });
  };
}
