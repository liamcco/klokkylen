import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Link, Outlet, redirect, RouterProvider, useMatchRoute } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CataloguePage } from "./catalogue/catalogue-page";
import { FridgePage } from "./fridge/fridge-page";
import { LiquorPage } from "./liquor/liquor-page";
import { StockRecordsPage } from "./stock-records/stock-records-page";
import { readHistoryRange, type HistoryRange } from "../../../shared/history";
import type { InventoryView } from "../../../shared/valuation";
import "./styles.css";

const queryClient = new QueryClient();
const rootRoute = createRootRoute({ component: AppLayout });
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
const readInventorySearch = (search: Record<string, unknown>): { range: HistoryRange; view: InventoryView } => ({
  range: readHistoryRange(String(search.range)) ?? "30",
  view: search.view === "liquor" ? "liquor" : "cans",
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

const navLinks = [
  { to: "/", label: "Fridge" },
  { to: "/admin/products", label: "Product catalogue" },
  { to: "/admin/stock-records", label: "Stock records" },
  { to: "/admin/liquor", label: "Liquor" },
] as const;
const navActiveOptions = { exact: true, includeSearch: false };

function AppLayout() {
  const matchRoute = useMatchRoute();
  const inEventLog = Boolean(matchRoute({ to: "/admin/history/events" }));

  return (
    <>
      <header className="sticky top-0 z-20 border-b bg-card">
        <nav aria-label="Main navigation" className="layout-width flex flex-wrap gap-1 py-2">
          {navLinks.map(({ to, label }) => (
            <Link key={to} to={to} activeOptions={navActiveOptions} className="nav-link">{label}</Link>
          ))}
          <Link to="/admin/inventory" search={readInventorySearch} activeOptions={navActiveOptions}
            inactiveProps={inEventLog ? { "aria-current": "location" } : undefined} className="nav-link">
            Inventory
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
