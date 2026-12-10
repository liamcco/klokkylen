import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import type { RecordDetail } from "@klokkylen/contracts/ledger";
import { RedoForm } from "./records-page";

const record: RecordDetail = {
  id: "12345678-1234-1234-1234-123456789abc", kind: "price", status: "void",
  effectiveAt: "2025-01-02T23:00:00.000Z", recordedAt: "2025-01-04T10:00:00.000Z",
  savedBy: "Admin", voidedAt: "2025-01-05T10:00:00.000Z", voidedBy: "Admin", voidReason: "Fel",
  fromReport: false, supplierName: null, note: null, backdatingReason: null, movements: [],
  price: { productId: "12345678-1234-1234-1234-123456789abc", amountMinor: 1234, effectiveDate: "2025-01-03" },
  bottleAction: null,
};

function render(item: RecordDetail) {
  return renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>
    <RedoForm item={item} onCancel={() => {}} onSave={async () => {}} />
  </QueryClientProvider>);
}

test("redo price form shows the original amount and effective date", () => {
  const html = render(record);
  expect(html).toContain('value="12.34"');
  expect(html).toContain("3 januari 2025");
});

test("redo bottle action form shows the original time and backdating reason", () => {
  const html = render({ ...record, kind: "bottle-opening", price: null,
    bottleAction: { productId: record.id, bottleId: record.id }, backdatingReason: "Glömd händelse" });
  expect(html).toContain("<legend");
  expect(html).toContain("Gör om öppning av flaska");
  expect(html).toContain('value="Glömd händelse"');
});
