import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import type { FridgeDrink } from "@klokkylen/contracts/catalogue";
import { Button } from "~/shared/ui/button";
import { cn } from "~/shared/utils";
import { jsonRequest } from "~/shared/api";
import { fridgeRequest, fridgeQuery } from "./api";

export function DrinkHeart({ drink }: { drink: FridgeDrink }) {
  const queryClient = useQueryClient();
  const mutationKey = ["fridge-heart", drink.id] as const;
  const pending = useMutationState({
    filters: { mutationKey, exact: true, status: "pending" },
    select: ({ state }) => state.variables as boolean,
  }).at(-1);
  const hearted = pending ?? drink.hearted;
  const count = drink.heartCount + Number(hearted) - Number(drink.hearted);
  const heart = useMutation({
    mutationKey,
    mutationFn: (hearted: boolean) => fridgeRequest<{ hearted: boolean }>(
      `/${drink.id}/heart`, jsonRequest("PUT", { hearted }),
    ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: fridgeQuery.queryKey }),
  });

  return <div className="shrink-0">
    <Button type="button" size="sm" variant="outline" className="min-h-10 gap-1.5"
      aria-pressed={hearted} aria-label={`Gilla ${drink.name}, ${count} gillamarkeringar`}
      disabled={pending !== undefined} onClick={() => heart.mutate(!drink.hearted)}>
      <Heart aria-hidden="true" className={cn(hearted && "fill-destructive text-destructive")} />
      <span className="tabular-nums">{count}</span>
    </Button>
    {heart.isError && <p role="alert" className="mt-1 max-w-24 text-xs text-destructive">Försök igen.</p>}
  </div>;
}
