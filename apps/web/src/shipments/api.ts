import { apiRequest } from "~/shared/api";

export function shipmentRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/shipments" + path, "Could not reach shipments. Try again.", init);
}
