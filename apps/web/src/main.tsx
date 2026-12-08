import { Dialog } from "@base-ui/react/dialog";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Link, Outlet, redirect, RouterProvider, useLocation, useMatchRoute } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { StrictMode, useState, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";
import { fridgeQuery, productsQuery } from "./catalogue/api";
import { hubSignInHref, sessionQuery, signOut } from "./auth/api";
import { SignInPage } from "./auth/sign-in-page";
import { FridgePage } from "./fridge/fridge-page";
import { historyEventsQuery, inventoryHistoryQuery, type EventLogSearch } from "./history/api";
import { liquorProductsQuery } from "./liquor/api";
import { pendingReportsQuery } from "./reports/api";
import { stockPurchasesQuery } from "./stock-purchases/api";
import { stockCountsQuery } from "./stock-counts/api";
import { valuationQuery } from "./valuation/api";
import { readHistoryRange, type HistoryRange } from "../../../shared/history";
import type { InventoryView } from "../../../shared/valuation";
import { onAccessLost } from "./shared/api";
import { Alert, AlertTitle } from "./shared/ui/alert";
import { Button } from "./shared/ui/button";
import { wishesQuery } from "./wishes/api";
import "./styles.css";

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000 } } });
const rootRoute = createRootRoute({
  beforeLoad: async () => ({ session: await queryClient.ensureQueryData(sessionQuery) }),
  component: AppLayout,
});
const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } => ({
    returnTo: typeof search.returnTo === "string" ? search.returnTo : undefined,
  }),
  loader: ({ context: { session } }) => {
    if (session) void queryClient.prefetchQuery(fridgeQuery);
    if (session?.admin) void queryClient.prefetchQuery(liquorProductsQuery);
  },
  component: FridgePage,
});
/** Admin pages. Others go to the fridge, where signed-out visitors sign in and come back. */
const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin",
  beforeLoad: ({ context: { session }, location }) => {
    if (!session) throw redirect({ to: "/", search: { returnTo: location.href }, replace: true });
    if (!session.admin) throw redirect({ to: "/", replace: true });
  },
});
const catalogueRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/products",
  validateSearch: (search: Record<string, unknown>): { create?: true } => ({
    create: search.create === true ? true : undefined,
  }),
  loader: () => { void queryClient.prefetchQuery(productsQuery); },
  component: lazyRouteComponent(() => import("./catalogue/catalogue-page"), "CataloguePage"),
});
const stockRecordsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/stock-records",
  validateSearch: (search: Record<string, unknown>): { liquorBarcode?: string } => {
    const barcode = search.liquorBarcode;
    return typeof barcode === "string" && barcode.trim() && barcode.length <= 128 && !/[\r\n\0]/.test(barcode)
      ? { liquorBarcode: barcode.trim() }
      : {};
  },
  loader: () => {
    void queryClient.prefetchQuery(stockCountsQuery);
    void queryClient.prefetchQuery(stockPurchasesQuery);
    void queryClient.prefetchQuery(productsQuery);
  },
  component: lazyRouteComponent(() => import("./stock-records/stock-records-page"), "StockRecordsPage"),
});
const reportsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/reports",
  loader: () => { void queryClient.prefetchQuery(pendingReportsQuery); },
  component: lazyRouteComponent(() => import("./reports/reports-page"), "ReportsPage"),
});
const wishlistRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/wishlist",
  loader: () => { void queryClient.prefetchQuery(wishesQuery); },
  component: lazyRouteComponent(() => import("./wishes/wishlist-page"), "WishlistPage"),
});
const stockCountRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/stock-counts",
  beforeLoad: () => { throw redirect({ to: "/admin/stock-records", replace: true }); },
});
const stockPurchaseRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/stock-purchases",
  beforeLoad: () => { throw redirect({ to: "/admin/stock-records", replace: true }); },
});
const legacyStockPurchaseRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/shipments",
  beforeLoad: () => { throw redirect({ to: "/admin/stock-records", replace: true }); },
});
const liquorRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/liquor",
  loader: () => { void queryClient.prefetchQuery(liquorProductsQuery); },
  component: lazyRouteComponent(() => import("./liquor/liquor-page"), "LiquorPage"),
});
const readInventorySearch = (search: Record<string, unknown>): { range: HistoryRange; view: InventoryView } => ({
  range: readHistoryRange(String(search.range)) ?? "30",
  view: search.view === "liquor" ? "liquor" : "cans",
});
const inventoryRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/inventory",
  validateSearch: readInventorySearch,
  loaderDeps: ({ search }) => ({ range: search.range }),
  loader: ({ deps: { range } }) => {
    void queryClient.prefetchQuery(valuationQuery);
    void queryClient.prefetchQuery(inventoryHistoryQuery(range));
  },
  component: lazyRouteComponent(() => import("./inventory/inventory-page"), "InventoryPage"),
});
const valuationRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/valuation",
  beforeLoad: () => { throw redirect({ to: "/admin/inventory", search: readInventorySearch({}), replace: true }); },
});
const historyRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/history",
  validateSearch: readInventorySearch,
  beforeLoad: ({ search }) => { throw redirect({ to: "/admin/inventory", search, replace: true }); },
});
const eventLogRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/history/events",
  validateSearch: (search: Record<string, unknown>): EventLogSearch => ({
    range: readHistoryRange(String(search.range)) ?? "30",
    at: typeof search.at === "string" && Number.isFinite(Date.parse(search.at)) ? search.at : undefined,
    scope: search.scope === "liquor" ? "liquor" : undefined,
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
  routeTree: rootRoute.addChildren([
    homeRoute,
    adminRoute.addChildren([catalogueRoute, stockRecordsRoute, reportsRoute, wishlistRoute, stockCountRoute, stockPurchaseRoute, legacyStockPurchaseRoute, liquorRoute, inventoryRoute, valuationRoute, historyRoute, eventLogRoute]),
  ]),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const adminNavLinks = [
  { to: "/", label: "Kyl" },
  { to: "/admin/products", label: "Produktkatalog" },
  { to: "/admin/stock-records", label: "Inventeringar och inköp" },
  { to: "/admin/reports", label: "Rapporter" },
  { to: "/admin/wishlist", label: "Önskemål" },
  { to: "/admin/liquor", label: "Sprit" },
] as const;
const navActiveOptions = { exact: true, includeSearch: false };

function AdminMenu({ name }: { name: string | null }) {
  const [open, setOpen] = useState(false);
  const matchRoute = useMatchRoute();
  const scope = useLocation({ select: (location) => location.search.scope });
  const inEventLog = Boolean(matchRoute({ to: "/admin/history/events" }));
  const liquorEventLog = inEventLog && scope === "liquor";

  function closeOnLinkClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      setOpen(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger render={<Button variant="ghost" className="h-11" />}>
        <Menu aria-hidden="true" /> Meny
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-foreground/55 motion-safe:transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed inset-y-0 right-0 z-40 flex w-80 max-w-[calc(100%-2.5rem)] flex-col border-l bg-card shadow-xl outline-none motion-safe:transition-transform data-ending-style:translate-x-full data-starting-style:translate-x-full">
          <div className="flex shrink-0 items-center justify-between border-b py-2 pr-2 pl-4">
            <Dialog.Title className="text-lg font-semibold tracking-tight">Meny</Dialog.Title>
            <Dialog.Close render={<Button variant="ghost" size="icon" className="size-11" aria-label="Stäng menyn" />}>
              <X aria-hidden="true" />
            </Dialog.Close>
          </div>
          <nav aria-label="Huvudmeny" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain p-3">
            {adminNavLinks.map(({ to, label }) => (
              <Link key={to} to={to} activeOptions={navActiveOptions} className="nav-link" onClick={closeOnLinkClick}
                inactiveProps={liquorEventLog && to === "/admin/liquor" ? { "aria-current": "location" } : undefined}>
                {label}
              </Link>
            ))}
            <Link to="/admin/inventory" search={readInventorySearch} activeOptions={navActiveOptions}
              className="nav-link" onClick={closeOnLinkClick}
              inactiveProps={inEventLog && !liquorEventLog ? { "aria-current": "location" } : undefined}>
              Lager
            </Link>
          </nav>
          <div className="shrink-0 border-t px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <AccountActions name={name} />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function AccountActions({ name }: { name: string | null }) {
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      {name && <span className="min-w-0 wrap-anywhere text-muted-foreground">{name}</span>}
      <Button variant="ghost" className="ml-auto h-11" onClick={() => void signOutAndReturn()}>Logga ut</Button>
    </div>
  );
}

function AppLayout() {
  const location = useLocation();
  const { data: session } = useQuery(sessionQuery);

  if (!session) {
    return (
      <main className="layout-width pt-10 pb-10 sm:pt-16">
        <SignInPage />
      </main>
    );
  }

  return (
    <>
      <header className="sticky top-0 z-20 border-b bg-card">
        <div className="layout-width flex items-center justify-end py-2">
          {session.admin ? <AdminMenu name={session.name} /> : <AccountActions name={session.name} />}
        </div>
      </header>
      <main className="layout-width pt-6 pb-10 sm:pt-10">
        {session.renewalRequired && (
          <Alert className="mb-6">
            <AlertTitle>Din CSK Hub-inloggning har gått ut. Förnya den för att fortsätta administrera.</AlertTitle>
            <Button variant="link" className="w-fit px-0" nativeButton={false}
              render={<a href={hubSignInHref(location.href)} />}>Förnya inloggningen</Button>
          </Alert>
        )}
        <Outlet />
      </main>
    </>
  );
}

async function refreshAccess() {
  await queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey });
  await router.invalidate();
}

async function signOutAndReturn() {
  await signOut();
  window.location.replace("/?hub=signed-out");
}

onAccessLost(() => {
  // Only a session that claims more access than the server grants needs refreshing.
  const session = queryClient.getQueryData(sessionQuery.queryKey);
  if (session) void refreshAccess();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
