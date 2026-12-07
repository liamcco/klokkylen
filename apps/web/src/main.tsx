import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Link, Outlet, redirect, RouterProvider, useMatchRoute } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { fridgeQuery, productsQuery } from "./catalogue/api";
import { FridgePage } from "./fridge/fridge-page";
import { historyEventsQuery, inventoryHistoryQuery, type EventLogSearch } from "./history/api";
import { liquorProductsQuery } from "./liquor/api";
import { shipmentsQuery } from "./shipments/api";
import { stockCountsQuery } from "./stock-counts/api";
import { valuationQuery } from "./valuation/api";
import { readHistoryRange, type HistoryRange } from "../../../shared/history";
import type { InventoryView } from "../../../shared/valuation";
import "./styles.css";

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000 } } });
const rootRoute = createRootRoute({ component: AppLayout });
const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  loader: () => {
    void queryClient.prefetchQuery(fridgeQuery);
    void queryClient.prefetchQuery(liquorProductsQuery);
  },
  component: FridgePage,
});
const catalogueRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/products",
  validateSearch: (search: Record<string, unknown>): { create?: true } => ({
    create: search.create === true ? true : undefined,
  }),
  loader: () => { void queryClient.prefetchQuery(productsQuery); },
  component: lazyRouteComponent(() => import("./catalogue/catalogue-page"), "CataloguePage"),
});
const stockRecordsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/stock-records",
  loader: () => {
    void queryClient.prefetchQuery(stockCountsQuery);
    void queryClient.prefetchQuery(shipmentsQuery);
    void queryClient.prefetchQuery(productsQuery);
  },
  component: lazyRouteComponent(() => import("./stock-records/stock-records-page"), "StockRecordsPage"),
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
  loader: () => { void queryClient.prefetchQuery(liquorProductsQuery); },
  component: lazyRouteComponent(() => import("./liquor/liquor-page"), "LiquorPage"),
});
const readInventorySearch = (search: Record<string, unknown>): { range: HistoryRange; view: InventoryView } => ({
  range: readHistoryRange(String(search.range)) ?? "30",
  view: search.view === "liquor" ? "liquor" : "cans",
});
const inventoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/inventory",
  validateSearch: readInventorySearch,
  loaderDeps: ({ search }) => ({ range: search.range }),
  loader: ({ deps: { range } }) => {
    void queryClient.prefetchQuery(valuationQuery);
    void queryClient.prefetchQuery(inventoryHistoryQuery(range));
  },
  component: lazyRouteComponent(() => import("./inventory/inventory-page"), "InventoryPage"),
});
const valuationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/valuation",
  beforeLoad: () => { throw redirect({ to: "/admin/inventory", search: readInventorySearch({}), replace: true }); },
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
  validateSearch: (search: Record<string, unknown>): EventLogSearch => ({
    range: readHistoryRange(String(search.range)) ?? "30",
    at: typeof search.at === "string" && Number.isFinite(Date.parse(search.at)) ? search.at : undefined,
    older: typeof search.older === "string" ? search.older : undefined,
    newer: typeof search.newer === "string" ? search.newer : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => { void queryClient.prefetchQuery(historyEventsQuery(deps)); },
  component: lazyRouteComponent(() => import("./history/event-log-page"), "EventLogPage"),
});
const router = createRouter({
  defaultPreload: "intent",
  defaultPreloadDelay: 50,
  defaultPreloadStaleTime: 0,
  routeTree: rootRoute.addChildren([homeRoute, catalogueRoute, stockRecordsRoute, stockCountRoute, shipmentRoute, liquorRoute, inventoryRoute, valuationRoute, historyRoute, eventLogRoute]),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const navLinks = [
  { to: "/", label: "Kyl" },
  { to: "/admin/products", label: "Produktkatalog" },
  { to: "/admin/stock-records", label: "Lagerposter" },
  { to: "/admin/liquor", label: "Sprit" },
] as const;
const navActiveOptions = { exact: true, includeSearch: false };

function AppLayout() {
  const matchRoute = useMatchRoute();
  const inEventLog = Boolean(matchRoute({ to: "/admin/history/events" }));

  return (
    <>
      <header className="sticky top-0 z-20 border-b bg-card">
        <nav aria-label="Huvudmeny" className="layout-width flex flex-wrap gap-1 py-2">
          {navLinks.map(({ to, label }) => (
            <Link key={to} to={to} preload="viewport" activeOptions={navActiveOptions} className="nav-link">{label}</Link>
          ))}
          <Link to="/admin/inventory" search={readInventorySearch} preload="viewport" activeOptions={navActiveOptions}
            inactiveProps={inEventLog ? { "aria-current": "location" } : undefined} className="nav-link">
            Lager
          </Link>
        </nav>
      </header>
      <main className="layout-width pt-6 pb-10 sm:pt-10">
        <Outlet />
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
