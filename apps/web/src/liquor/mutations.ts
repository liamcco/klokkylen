import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import type { BottleActionBody, BottleActionKind } from "@klokkylen/contracts/liquor";
import { refreshInventory } from "~/inventory/cache";
import { voidRecord } from "~/records/api";
import { stockPurchasesQuery } from "~/stock-purchases/api";
import { saveBottleAction } from "./api";

/** Öppna or Töm for one bottle. */
export function bottleActionOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: ({ bottleId, kind, body = {} }: { bottleId: string; kind: BottleActionKind; body?: BottleActionBody }) =>
      saveBottleAction(bottleId, kind, body),
    onSuccess: () => refreshInventory(queryClient),
  });
}

/** Voids (Makulera) an Öppna or Töm, which restores the bottle. */
export function voidBottleActionOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => voidRecord(id, { reason }),
    onSuccess: async () => {
      await Promise.all([refreshInventory(queryClient), queryClient.invalidateQueries({ queryKey: stockPurchasesQuery.queryKey })]);
    },
  });
}
