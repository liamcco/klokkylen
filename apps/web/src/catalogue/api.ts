export async function catalogueRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api/products" + path, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error ?? "Could not reach the catalogue. Try again.");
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
