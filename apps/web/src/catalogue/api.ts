import { apiRequest } from "~/shared/api";

export { jsonRequest } from "~/shared/api";

export function catalogueRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/products" + path, "Could not reach the catalogue. Try again.", init);
}
