import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CataloguePage } from "./catalogue/catalogue-page";
import { FridgePage } from "./fridge/fridge-page";
import { LiquorPage } from "./liquor/liquor-page";
import { ShipmentPage } from "./shipments/shipment-page";
import { StockCountPage } from "./stock-counts/stock-count-page";
import { ValuationPage } from "./valuation/valuation-page";
import { readHistoryRange, type HistoryRange } from "../../../shared/history";
import "./styles.css";

const queryClient = new QueryClient();
const rootRoute = createRootRoute();
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: FridgePage });
const catalogueRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/products",
  component: CataloguePage,
});
const stockCountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/stock-counts",
  component: StockCountPage,
});
const shipmentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/shipments",
  component: ShipmentPage,
});
const liquorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/liquor",
  component: LiquorPage,
});
const valuationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/valuation",
  component: ValuationPage,
});
const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/history",
  validateSearch: (search: Record<string, unknown>) => ({ range: readHistoryRange(String(search.range)) ?? "30" as const }),
  component: lazyRouteComponent(() => import("./history/history-page"), "HistoryPage"),
});
const eventLogRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/history/events",
  validateSearch: (search: Record<string, unknown>): {
    range: HistoryRange;
    at?: string;
    older?: string;
    newer?: string;
  } => ({
    range: readHistoryRange(String(search.range)) ?? "30",
    at: typeof search.at === "string" && Number.isFinite(Date.parse(search.at)) ? search.at : undefined,
    older: typeof search.older === "string" ? search.older : undefined,
    newer: typeof search.newer === "string" ? search.newer : undefined,
  }),
  component: lazyRouteComponent(() => import("./history/event-log-page"), "EventLogPage"),
});
const router = createRouter({
  routeTree: rootRoute.addChildren([homeRoute, catalogueRoute, stockCountRoute, shipmentRoute, liquorRoute, valuationRoute, historyRoute, eventLogRoute]),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
