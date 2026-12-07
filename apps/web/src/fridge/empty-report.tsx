import { useMutation, useQueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import type { FridgeDrink } from "../../../../shared/catalogue";
import { Button } from "~/shared/ui/button";
import { catalogueRequest, fridgeQuery } from "../catalogue/api";
import { pendingReportsQuery } from "../reports/api";

export function ReportedEmptyBadge() {
  return <span title="Rapporterad som slut"
    className="inline-flex shrink-0 items-center justify-center rounded-full bg-card p-1 text-destructive">
    <TriangleAlert aria-hidden="true" className="size-4" />
    <span className="sr-only">Rapporterad som slut</span>
  </span>;
}

export function EmptyReport({ drink }: { drink: FridgeDrink }) {
  const queryClient = useQueryClient();
  const report = useMutation({
    mutationFn: () => catalogueRequest<{ id: string }>(`/fridge/${drink.id}/empty-report`, { method: "POST" }),
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: fridgeQuery.queryKey }),
      queryClient.invalidateQueries({ queryKey: pendingReportsQuery.queryKey }),
    ]),
  });

  if (drink.availability === "Sold out" && !drink.reportedEmpty) return null;
  return <div className="grid justify-items-start gap-2 border-t pt-3">
    {drink.reportedEmpty ? <p className="flex items-center gap-1 text-sm">
      <TriangleAlert aria-hidden="true" className="size-4 text-destructive" />
      Drycken har rapporterats som slut.
    </p> : <p className="text-sm text-muted-foreground">Rapportera om drycken är slut både i kylen och i reservlagret.</p>}
    <Button type="button" variant="outline" disabled={drink.reportedEmpty || report.isPending} onClick={() => report.mutate()}>
      Inga kvar
    </Button>
    {report.isError && !drink.reportedEmpty && <p role="alert" className="text-sm text-destructive">{report.error.message}</p>}
  </div>;
}
