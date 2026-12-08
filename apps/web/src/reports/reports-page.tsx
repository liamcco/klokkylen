import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PendingEmptyReport } from "../../../../shared/stock-counts";
import { maxStockQuantity } from "../../../../shared/stock-counts";
import { jsonRequest } from "~/shared/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { Label } from "~/shared/ui/label";
import { refreshStock } from "../stock-counts/api";
import { pendingReportsQuery, reportRequest } from "./api";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });

export function ReportsPage() {
  const reports = useQuery(pendingReportsQuery);
  return <>
    <header className="mb-5 border-b pb-4">
      <h1>Rapporter</h1>
      <p className="mt-2 text-sm text-muted-foreground">Kontrollera hur många som finns kvar i kylen och reservlagret.</p>
    </header>
    {reports.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in rapporter…</p>}
    {reports.isError && <Alert variant="destructive">
      <AlertTitle>{reports.error.message}</AlertTitle>
      <Button variant="link" onClick={() => void reports.refetch()}>Försök igen</Button>
    </Alert>}
    {reports.data?.length === 0 && <p role="status" className="text-sm text-muted-foreground">Inga väntande rapporter.</p>}
    {Boolean(reports.data?.length) && <ul className="divide-y rounded-xl border bg-card px-4 sm:px-5">
      {reports.data?.map((report) => <ReportRow key={report.id} report={report} />)}
    </ul>}
  </>;
}

function ReportRow({ report }: { report: PendingEmptyReport }) {
  const [denying, setDenying] = useState(false);
  const queryClient = useQueryClient();
  const resolve = useMutation({
    mutationFn: (resolution: { decision: "confirmed" } | { decision: "denied"; quantity: number }) =>
      reportRequest<{ id: string }>(`/${report.id}/resolution`, jsonRequest("POST", resolution)),
    onSuccess: () => refreshStock(queryClient),
  });

  function deny(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const quantity = Number(new FormData(event.currentTarget).get("quantity"));
    resolve.mutate({ decision: "denied", quantity });
  }

  return <li className="grid gap-3 py-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="wrap-anywhere font-semibold">{report.productName}</h2>
        <p className="text-sm text-muted-foreground">
          Rapporterad <time dateTime={report.reportedAt}>{dateTime.format(new Date(report.reportedAt))}</time>
          {report.reportedBy && ` av ${report.reportedBy}`}
        </p>
      </div>
      {!denying && <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={resolve.isPending} onClick={() => resolve.mutate({ decision: "confirmed" })}>Bekräfta att drycken är slut</Button>
        <Button type="button" variant="outline" disabled={resolve.isPending} onClick={() => setDenying(true)}>Ange antal kvar</Button>
      </div>}
    </div>
    {denying && <form onSubmit={deny} className="flex flex-wrap items-end gap-2">
      <Label className="grid gap-1.5" htmlFor={`quantity-${report.id}`}>Antal kvar
        <Input id={`quantity-${report.id}`} name="quantity" type="number" className="w-28"
          min={1} max={maxStockQuantity} step={1} required autoFocus />
      </Label>
      <Button type="submit" disabled={resolve.isPending}>Spara antal</Button>
      <Button type="button" variant="ghost" disabled={resolve.isPending} onClick={() => setDenying(false)}>Avbryt</Button>
    </form>}
    {resolve.isError && <p role="alert" className="text-sm text-destructive">{resolve.error.message}</p>}
  </li>;
}
