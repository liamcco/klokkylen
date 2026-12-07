import { queryOptions } from "@tanstack/react-query";
import type { ShipmentSummary } from "../../../../shared/shipments";
import { apiRequest } from "~/shared/api";

export function shipmentRequest<T>(path: string, init?: RequestInit) {
  return apiRequest<T>("/shipments" + path, "Det gick inte att nå inköpen. Försök igen.", init);
}

export const shipmentsQuery = queryOptions({
  queryKey: ["shipments"],
  queryFn: ({ signal }) => shipmentRequest<ShipmentSummary[]>("", { signal }),
});
