const accessMessages = {
  SIGN_IN_REQUIRED: "Logga in med CSK Hub igen.",
  ADMIN_REQUIRED: "Bara Klokkylens administratörer kan göra det här.",
  HUB_RENEWAL_REQUIRED: "Din CSK Hub-inloggning har gått ut. Förnya den för att fortsätta.",
} as const;
type AccessCode = keyof typeof accessMessages;

const accessListeners = new Set<(code: AccessCode) => void>();
let activeRequests = new AbortController();

export function subscribeToAccessRefusals(listener: (code: AccessCode) => void) {
  accessListeners.add(listener);
  return () => { accessListeners.delete(listener); };
}

export function cancelPrivateRequests() {
  activeRequests.abort();
  activeRequests = new AbortController();
}

function isAccessCode(code: unknown): code is AccessCode {
  return typeof code === "string" && Object.hasOwn(accessMessages, code);
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

export async function apiRequest<T>(path: string, fallback: string, init?: RequestInit): Promise<T> {
  const signal = init?.signal ? AbortSignal.any([init.signal, activeRequests.signal]) : activeRequests.signal;
  const response = await fetch("/api" + path, { ...init, signal, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    signal.throwIfAborted();
    const code: unknown = body?.code;
    if (isAccessCode(code)) {
      for (const listener of accessListeners) listener(code);
      throw new ApiError(accessMessages[code], response.status, code);
    }
    throw new ApiError(typeof body?.error === "string" ? body.error : fallback, response.status,
      typeof code === "string" ? code : undefined);
  }
  const data: T = await response.json();
  signal.throwIfAborted();
  return data;
}

export function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
