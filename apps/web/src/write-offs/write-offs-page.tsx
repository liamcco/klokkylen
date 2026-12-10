import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { wasteReasonLabels, type WriteOffKind, type WriteOffSummary } from "@klokkylen/contracts/write-offs";
import { productsQuery } from "~/catalogue/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { Button, buttonVariants } from "~/shared/ui/button";
import { AppDialog } from "~/shared/ui/dialog";
import { writeOffsQuery } from "./api";
import { WriteOffDetails } from "./write-off-details";
import { WriteOffForm, type WriteOffPrefill } from "./write-off-form";

const route = getRouteApi("/admin/write-offs");
const kinds = {
  waste: { name: "Svinn", create: "Nytt svinn", empty: "Inget svinn registrerat ännu." },
  representation: { name: "Representation", create: "Ny representation", empty: "Ingen representation registrerad ännu." },
} as const satisfies Record<WriteOffKind, object>;

const timeZone = "Europe/Oslo";
const monthYear = new Intl.DateTimeFormat("sv-SE", { month: "long", year: "numeric", timeZone });
const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone });

function byMonth(records: WriteOffSummary[]) {
  const months = new Map<string, WriteOffSummary[]>();
  for (const record of records) {
    const month = monthYear.format(new Date(record.effectiveAt));
    months.set(month, [...(months.get(month) ?? []), record]);
  }
  return months;
}

export function WriteOffsPage() {
  const navigate = route.useNavigate();
  const { kind, record, draft } = route.useSearch();
  const [prefill, setPrefill] = useState<WriteOffPrefill>();
  const open = Boolean(record || draft);
  const catalogue = useQuery({ ...productsQuery, enabled: open });
  const list = useQuery(writeOffsQuery(kind));
  const { name, create, empty } = kinds[kind];

  function close() {
    setPrefill(undefined);
    void navigate({ search: { kind }, replace: true, resetScroll: false });
  }

  return (
    <>
      <header className="grid gap-5 border-b border-primary/25 pb-5 sm:flex sm:items-end sm:justify-between">
        <h1>Svinn och representation</h1>
        <Button type="button" size="lg" className="h-11 px-2 sm:px-4" aria-haspopup="dialog"
          onClick={() => void navigate({ search: { kind, draft: true }, resetScroll: false })}>
          <Plus aria-hidden="true" /> {create}
        </Button>
      </header>

      <nav className="my-4 flex flex-wrap gap-1.5" aria-label="Välj typ">
        {(Object.keys(kinds) as WriteOffKind[]).map((value) => (
          <Link key={value} to="/admin/write-offs" search={{ kind: value }} resetScroll={false} preload={false}
            aria-current={value === kind ? "page" : undefined}
            className={buttonVariants({ variant: value === kind ? "secondary" : "ghost", className: "min-h-10 rounded-md aria-[current=page]:font-semibold" })}>
            {kinds[value].name}
          </Link>
        ))}
      </nav>

      <div className="grid gap-5">
        {list.isPending && <p role="status" className="text-sm text-muted-foreground">Läser in {name.toLowerCase()}…</p>}
        {list.isError && <Alert variant="destructive">
          <AlertTitle>{list.error.message}</AlertTitle>
          <Button variant="link" className="w-fit px-0" onClick={() => void list.refetch()}>Försök igen</Button>
        </Alert>}
        {list.isSuccess && !list.data.length && (
          <p className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground" role="status">{empty}</p>
        )}
        {[...byMonth(list.data ?? [])].map(([month, records]) => (
          <section key={month} className="overflow-hidden rounded-xl border bg-card">
            <h2 className="border-b bg-muted/45 px-4 py-2.5 text-sm font-semibold capitalize sm:px-5">{month}</h2>
            <ul className="divide-y">
              {records.map(({ id, effectiveAt, status, reason }) => (
                <li key={id}>
                  <Link to="/admin/write-offs" search={{ kind, record: id }} aria-haspopup="dialog" preload={false} resetScroll={false}
                    className={buttonVariants({ variant: "ghost", className: "h-auto min-h-14 w-full justify-start gap-3 rounded-none px-3 py-2 text-left focus-visible:ring-inset sm:px-5" })}>
                    <time dateTime={effectiveAt} className="tabular-nums">{dateTime.format(new Date(effectiveAt))}</time>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                      <span className={status === "void" ? "line-through opacity-70" : undefined}>{name}</span>
                      {reason && <span className="font-normal text-muted-foreground">{wasteReasonLabels[reason]}</span>}
                      {status === "void" && <Badge variant="secondary">Makulerad</Badge>}
                    </span>
                    <ChevronRight aria-hidden="true" className="ml-auto text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <AppDialog open={open} onClose={close} wide key={record ?? (draft ? "new" : "closed")} title={record ? name : create}>
        {!catalogue.data
          ? catalogue.isError
            ? <Alert variant="destructive">
              <AlertTitle>{catalogue.error.message}</AlertTitle>
              <Button variant="link" className="w-fit px-0" onClick={() => void catalogue.refetch()}>Försök igen</Button>
            </Alert>
            : <p role="status">Läser in produktkatalogen…</p>
          : record
            ? <WriteOffDetails kind={kind} id={record} catalogue={catalogue.data}
              onRedo={(values) => {
                setPrefill(values);
                void navigate({ search: { kind, draft: true }, replace: true, resetScroll: false });
              }} />
            : <WriteOffForm kind={kind} catalogue={catalogue.data} prefill={prefill} onCancel={close}
              onSave={(id) => {
                setPrefill(undefined);
                void navigate({ search: { kind, record: id }, replace: true, resetScroll: false });
              }} />}
      </AppDialog>
    </>
  );
}
