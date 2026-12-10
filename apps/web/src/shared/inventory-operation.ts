import { ApiError } from "./api";

const pending = new Map<string, string>();

function storedKeys() {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

export async function submitInventoryOperation<T>(
  scope: string, body: object, send: (request: RequestInit) => Promise<T>,
) {
  const serialized = JSON.stringify(body);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([scope, serialized])));
  const entry = `klokkylen:operation:${btoa(String.fromCharCode(...new Uint8Array(hash)))}`;
  const storage = storedKeys();
  const key = pending.get(entry) ?? storage?.getItem(entry) ?? crypto.randomUUID();
  pending.set(entry, key);
  try {
    storage?.setItem(entry, key);
  } catch {
    // In-memory retries still work if tab storage is full or disabled.
  }
  const complete = () => {
    if (pending.get(entry) !== key) return;
    pending.delete(entry);
    if (storage?.getItem(entry) === key) storage.removeItem(entry);
  };
  try {
    const result = await send({
      method: "POST", body: serialized,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    });
    complete();
    return result;
  } catch (error) {
    // An interrupted request may have committed. Keep its key through retries and renewal.
    if (error instanceof ApiError && error.status >= 400 && error.status < 500 &&
        error.status !== 401 && error.status !== 403) complete();
    throw error;
  }
}
