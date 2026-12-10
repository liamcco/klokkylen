import { useQuery, type QueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { DatedHistoryEvent, HistoryEvent } from "@klokkylen/contracts/history";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { productsQuery, sellingPricesQuery } from "~/catalogue/api";
import { formatPrice } from "~/catalogue/format";
import { PriceEntryAudit } from "~/catalogue/price-history";
import { liquorBottleHistoryQuery } from "~/liquor/api";
import { BottleHistory } from "~/liquor/bottle-history";
import { stockPurchaseQuery } from "~/stock-purchases/api";
import { StockPurchaseDetails } from "~/stock-purchases/stock-purchase-details";
import { stockCountQuery } from "~/stock-counts/api";
import { CountDetails } from "~/stock-counts/count-details";

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });
const date = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeZone: "Europe/Oslo" });

export function prefetchEventDetails(client: QueryClient, event: HistoryEvent) {
  const staleTime = 30_000;
  switch (event.kind) {
    case "stock-purchase":
    case "stock-purchase-correction":
      void client.prefetchQuery(productsQuery);
      void client.prefetchQuery({ ...stockPurchaseQuery(event.id), staleTime });
      break;
    case "stock-count":
    case "stock-count-correction":
      void client.prefetchQuery({ ...stockCountQuery(event.id), staleTime });
      break;
    case "price":
    case "price-correction":
      void client.prefetchQuery({ ...sellingPricesQuery(event.productId), staleTime });
      break;
    case "bottle-arrival":
    case "bottle-open":
    case "bottle-empty":
    case "bottle-open-reversed":
    case "bottle-empty-restored":
    case "bottle-empty-corrected":
    case "bottle-cost-corrected":
    case "bottle-removed":
      void client.prefetchQuery(liquorBottleHistoryQuery(event.productId));
  }
}

function RecordError({ message, retry }: { message: string; retry: () => void }) {
  return <Alert variant="destructive">
    <AlertTitle>{message}</AlertTitle>
    <Button type="button" variant="link" className="w-fit px-0" onClick={retry}>Försök igen</Button>
  </Alert>;
}

function HistoryStockPurchase({ id }: { id: string }) {
  const catalogue = useQuery(productsQuery);
  if (catalogue.isPending) return <p role="status">Läser in inköp…</p>;
  if (catalogue.isError) return <RecordError message={catalogue.error.message} retry={() => void catalogue.refetch()} />;
  return <StockPurchaseDetails id={id} catalogue={catalogue.data} inline />;
}

function HistoryPrice({ id, productId }: { id: string; productId: string }) {
  const prices = useQuery(sellingPricesQuery(productId));
  if (prices.isPending) return <p role="status">Läser in prisändring…</p>;
  if (prices.isError) return <RecordError message={prices.error.message} retry={() => void prices.refetch()} />;
  const entry = prices.data.find((price) => price.id === id);
  if (!entry) return <p role="status">Prisändringen kunde inte hittas.</p>;
  return <>
    <p><strong>{formatPrice(entry.amountMinor)}</strong></p>
    <PriceEntryAudit entry={entry} inline />
  </>;
}

function EventRecord({ event }: { event: HistoryEvent }) {
  switch (event.kind) {
    case "stock-purchase":
    case "stock-purchase-correction": return <HistoryStockPurchase id={event.id} />;
    case "stock-count":
    case "stock-count-correction": return <CountDetails id={event.id} inline />;
    case "price":
    case "price-correction": return <HistoryPrice id={event.id} productId={event.productId} />;
    case "bottle-arrival":
    case "bottle-open":
    case "bottle-empty":
    case "bottle-open-reversed":
    case "bottle-empty-restored":
    case "bottle-empty-corrected":
    case "bottle-cost-corrected":
    case "bottle-removed": return <BottleHistory productId={event.productId} bottleId={event.id} inline />;
    case "report-superseded": {
      const { reportedAt, reportedBy, source } = event.report;
      return <div className="grid gap-2">
        <p>Rapporterad <time dateTime={reportedAt}>{dateTime.format(new Date(reportedAt))}</time>
          {reportedBy && ` av ${reportedBy}`}.</p>
        {source.withdrawn ? <p>Inventeringen som ersatte rapporten ångrades.</p>
          : <Link to="/admin/stock-records" search={{ record: { kind: source.kind, id: source.id } }} className="w-fit text-primary underline">
            {source.kind === "count" ? "Visa inventeringen som ersatte rapporten" : "Visa inköpet som ersatte rapporten"}
          </Link>}
      </div>;
    }
  }
}

export function EventDetails({ event }: { event: DatedHistoryEvent }) {
  return <div className="grid gap-2">
    {event.effectiveAt && <p className="text-muted-foreground">
      Berörd tid <time dateTime={event.effectiveAt}>
        {(event.kind === "price-correction" ? date : dateTime).format(new Date(event.effectiveAt))}
      </time>
    </p>}
    {event.recordedAt && event.recordedAt !== event.at &&
      (event.kind === "bottle-arrival" || event.kind === "bottle-open" || event.kind === "bottle-empty") && <p className="text-muted-foreground">
      Registrerad <time dateTime={event.recordedAt}>{dateTime.format(new Date(event.recordedAt))}</time>
    </p>}
    <EventRecord event={event} />
  </div>;
}
