import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import type { SaveWriteOffBody, WriteOffKind } from "@klokkylen/contracts/write-offs";
import { refreshInventory } from "~/inventory/cache";
import { voidRecord } from "~/records/api";
import { saveWriteOff, writeOffQuery } from "./api";

/** A backdated save or a void re-posts later movements, so every Svinn and Representation list and detail may have changed. */
function refreshWriteOffs(queryClient: QueryClient, except?: string) {
  return queryClient.invalidateQueries({
    queryKey: ["write-offs"],
    predicate: ({ queryKey }) => except === undefined || queryKey[2] !== except,
  });
}

export function saveWriteOffOptions(queryClient: QueryClient, kind: WriteOffKind) {
  return mutationOptions({
    mutationFn: (body: SaveWriteOffBody) => saveWriteOff(kind, body),
    onSuccess: async (saved) => {
      queryClient.setQueryData(writeOffQuery(kind, saved.id).queryKey, saved);
      await Promise.all([refreshInventory(queryClient), refreshWriteOffs(queryClient, saved.id)]);
    },
  });
}

export function voidWriteOffOptions(queryClient: QueryClient) {
  return mutationOptions({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => voidRecord(id, { reason }),
    onSuccess: async () => {
      await Promise.all([refreshInventory(queryClient), refreshWriteOffs(queryClient)]);
    },
  });
}
