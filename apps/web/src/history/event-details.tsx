import { useQuery } from "@tanstack/react-query";
import type { HistoryEvent } from "@klokkylen/contracts/history";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { productsQuery, sellingPricesQuery } from "~/catalogue/api";
import { formatDate, formatPrice } from "~/catalogue/format";
import { PriceEntryAudit } from "~/catalogue/price-history";
import { BottleHistory } from "~/liquor/bottle-history";
import { StockPurchaseDetails } from "~/stock-purchases/stock-purchase-details";
import { CountDetails } from "~/stock-counts/count-details";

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
    <p><strong>{formatPrice(entry.amountMinor)}</strong> gäller från <time>{formatDate(entry.effectiveDate)}</time></p>
    <PriceEntryAudit entry={entry} inline />
  </>;
}

export function EventDetails({ event }: { event: HistoryEvent }) {
  switch (event.kind) {
    case "stock-purchase": return <HistoryStockPurchase id={event.id} />;
    case "stock-count": return <CountDetails id={event.id} inline />;
    case "price": return <HistoryPrice id={event.id} productId={event.productId} />;
    case "bottle-arrival":
    case "bottle-open":
    case "bottle-empty":
    case "bottle-open-reversed":
    case "bottle-empty-restored": return <BottleHistory productId={event.productId} bottleId={event.id} inline />;
  }
}
