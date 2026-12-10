import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { refreshInventory } from "~/inventory/cache";
import { resolveReport, type Resolution } from "./api";

export function resolveReportOptions(queryClient: QueryClient, id: string) {
  return mutationOptions({
    mutationFn: (resolution: Resolution) => resolveReport(id, resolution),
    onSuccess: () => refreshInventory(queryClient),
  });
}
