import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { refreshInventory } from "~/inventory/cache";
import { jsonRequest } from "~/shared/api";
import { reportRequest } from "./api";

type Resolution = { decision: "confirmed" } | { decision: "denied"; quantity: number };

export function resolveReportOptions(queryClient: QueryClient, id: string) {
  return mutationOptions({
    mutationFn: (resolution: Resolution) =>
      reportRequest<{ id: string }>(`/${id}/resolution`, jsonRequest("POST", resolution)),
    onSuccess: () => refreshInventory(queryClient),
  });
}
