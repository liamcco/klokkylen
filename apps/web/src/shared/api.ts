const accessCodes = new Set(["SIGN_IN_REQUIRED", "ADMIN_REQUIRED", "HUB_RENEWAL_REQUIRED"]);
let accessLost = () => {};

/** Called when the server refuses a request for lack of sign-in or admin access. */
export function onAccessLost(handler: () => void) {
  accessLost = handler;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

export async function apiRequest<T>(path: string, fallback: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api" + path, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (accessCodes.has(body?.code)) {
      accessLost();
      if (body.code === "HUB_RENEWAL_REQUIRED") throw new ApiError("Din CSK Hub-inloggning har gått ut. Förnya den för att fortsätta.", response.status, body.code);
      throw new ApiError(body.code === "SIGN_IN_REQUIRED" ? "Logga in med CSK Hub igen." : "Bara Klokkylens administratörer kan göra det här.", response.status, body.code);
    }
    throw new ApiError(body?.error ?? fallback, response.status, body?.code);
  }
  return response.json();
}

export function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
