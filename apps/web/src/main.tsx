import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, redirect, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CataloguePage } from "./catalogue/catalogue-page";
import { FridgePage } from "./fridge/fridge-page";
import { LiquorPage } from "./liquor/liquor-page";
import { StockRecordsPage } from "./stock-records/stock-records-page";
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
const stockRecordsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/stock-records",
  component: StockRecordsPage,
});
const stockCountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/stock-counts",
  beforeLoad: () => { throw redirect({ to: "/admin/stock-records", replace: true }); },
});
const shipmentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/shipments",
  beforeLoad: () => { throw redirect({ to: "/admin/stock-records", replace: true }); },
});
const liquorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/liquor",
  component: LiquorPage,
});
const readInventorySearch = (search: Record<string, unknown>): { range: HistoryRange } => ({
  range: readHistoryRange(String(search.range)) ?? "30",
});
const inventoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/inventory",
  validateSearch: readInventorySearch,
  component: lazyRouteComponent(() => import("./inventory/inventory-page"), "InventoryPage"),
});
const valuationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/valuation",
  beforeLoad: () => { throw redirect({ to: "/admin/inventory", search: { range: "30" }, replace: true }); },
});
const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/history",
  validateSearch: readInventorySearch,
  beforeLoad: ({ search }) => { throw redirect({ to: "/admin/inventory", search, replace: true }); },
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
  routeTree: rootRoute.addChildren([homeRoute, catalogueRoute, stockRecordsRoute, stockCountRoute, shipmentRoute, liquorRoute, inventoryRoute, valuationRoute, historyRoute, eventLogRoute]),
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
