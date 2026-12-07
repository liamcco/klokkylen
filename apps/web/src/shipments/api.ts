import { apiRequest } from "~/shared/api";

export function shipmentRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/shipments" + path, "Det gick inte att nå leveranserna. Försök igen.", init);
}
