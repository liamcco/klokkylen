import { useState } from "react";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PendingEmptyReport } from "@klokkylen/contracts/stock-counts";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Form } from "~/shared/ui/form";
import { FormInput } from "~/shared/ui/form-field";
import { wholeNumber } from "~/shared/form-validation";
import { pendingReportsQuery } from "./api";
import { resolveReportOptions } from "./mutations";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });

export function ReportsPage() {
  const reports = useQuery(pendingReportsQuery);
  return <>
    <header className="mb-5 border-b pb-4">
      <h1>Rapporterat som slut</h1>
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
  const resolve = useMutation(resolveReportOptions(queryClient, report.id));

  const form = useForm({
    defaultValues: { quantity: "" },
    onSubmit: ({ value }) => resolve.mutate({ decision: "denied", quantity: Number(value.quantity) }),
  });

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
    {denying && <Form submit={() => form.handleSubmit()} className="flex flex-wrap items-start gap-2">
      <form.Field name="quantity" validators={{ onSubmit: ({ value }) => wholeNumber(value, 1, maxStockQuantity) }}>
        {(field) => <FormInput field={field} label="Antal kvar" className="w-auto gap-1.5" id={`quantity-${report.id}`}
          control={{ className: "w-28", inputMode: "numeric", "aria-required": true, autoFocus: true, disabled: resolve.isPending }} />}
      </form.Field>
      <Button type="submit" className="mt-5" disabled={resolve.isPending}>Spara antal</Button>
      <Button type="button" variant="ghost" className="mt-5" disabled={resolve.isPending} onClick={() => { form.reset(); setDenying(false); }}>Avbryt</Button>
    </Form>}
    {resolve.isError && <p role="alert" className="text-sm text-destructive">{resolve.error.message}</p>}
  </li>;
}
