import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, Outlet, useLocation, useRouter } from "@tanstack/react-router";
import {
  ChartColumn, Ellipsis, Flag, History, Package, Refrigerator, ScrollText, ShoppingBasket, Trash2, Warehouse, X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { hubSignInHref, sameSessionScope, sessionQuery, signOut } from "~/auth/api";
import { SignInPage } from "~/auth/sign-in-page";
import { pendingReportsQuery } from "~/reports/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { Button } from "~/shared/ui/button";
import { cn } from "~/shared/utils";
import { shoppingListQuery } from "~/shopping-list/api";

const rootRoute = getRouteApi("__root__");

type NavLink = {
  to: "/" | "/admin/stock" | "/admin/shopping-list" | "/admin/records" | "/admin/products" | "/admin/write-offs" | "/admin/reports" | "/admin/inventory";
  label: string;
  icon: LucideIcon;
  search?: Record<string, unknown> | ((search: Record<string, unknown>) => Record<string, unknown>);
};

/** The links used most, shown as tabs on a phone. The rest sit behind Mer. */
const primaryLinks: NavLink[] = [
  { to: "/", label: "Kyl", icon: Refrigerator },
  { to: "/admin/stock", label: "Lager", icon: Warehouse },
  { to: "/admin/shopping-list", label: "Att köpa", icon: ShoppingBasket },
  { to: "/admin/records", label: "Händelser", icon: ScrollText },
];
const moreLinks: NavLink[] = [
  { to: "/admin/products", label: "Produktkatalog", icon: Package },
  { to: "/admin/write-offs", label: "Svinn och representation", icon: Trash2, search: { kind: "waste" } },
  { to: "/admin/reports", label: "Rapporterat som slut", icon: Flag },
  { to: "/admin/inventory", label: "Statistik", icon: ChartColumn },
];
const navActiveOptions = { exact: true, includeSearch: false };

function useNavCounts(enabled: boolean) {
  const reports = useQuery({ ...pendingReportsQuery, enabled, refetchInterval: false });
  const shoppingList = useQuery({ ...shoppingListQuery, enabled, refetchInterval: false });
  return {
    "/admin/reports": reports.data?.length ?? 0,
    "/admin/shopping-list": shoppingList.data ? shoppingList.data.belowMinimum.length + shoppingList.data.wishes.length : 0,
  } as Partial<Record<NavLink["to"], number>>;
}

function countLabel(to: NavLink["to"], count: number) {
  return `${count} ${to === "/admin/reports" ? "väntande" : "aktiva"}`;
}

function TabLink({ link, count }: { link: NavLink; count: number }) {
  const { label, icon: Icon, ...target } = link;
  return (
    <Link {...target} activeOptions={navActiveOptions} className="tab-link">
      <span className="tab-indicator">
        <Icon aria-hidden="true" className="size-5" />
        {count > 0 && <span aria-hidden="true" className="tab-dot" />}
      </span>
      {label}
      {count > 0 && <span className="sr-only">, {countLabel(link.to, count)}</span>}
    </Link>
  );
}

/** The tab bar a phone uses to move around. */
function TabBar({ accountActions }: { accountActions: ReactNode }) {
  const [open, setOpen] = useState(false);
  const counts = useNavCounts(true);
  const pathname = useLocation({ select: (location) => location.pathname });
  const moreActive = moreLinks.some(({ to }) => to === pathname);
  const pendingMore = moreLinks.reduce((sum, { to }) => sum + (counts[to] ?? 0), 0);

  // The sheet closes itself whenever the page changes.
  useEffect(() => setOpen(false), [pathname]);

  return (
    <nav aria-label="Huvudmeny" className="tab-bar md:hidden">
      {primaryLinks.map((link) => <TabLink key={link.to} link={link} count={counts[link.to] ?? 0} />)}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger className="tab-link" aria-current={moreActive ? "page" : undefined}>
          <span className="tab-indicator" data-active={moreActive || open ? "" : undefined}>
            <Ellipsis aria-hidden="true" className="size-5" />
            {pendingMore > 0 && <span aria-hidden="true" className="tab-dot" />}
          </span>
          Mer
          {pendingMore > 0 && <span className="sr-only">, {pendingMore} väntande</span>}
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-40 bg-foreground/55 motion-safe:transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
          <Dialog.Popup className="fixed inset-x-0 bottom-0 z-40 flex max-h-[85dvh] flex-col rounded-t-3xl border-t bg-card shadow-xl outline-none motion-safe:transition-transform data-ending-style:translate-y-full data-starting-style:translate-y-full">
            <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-border" />
            <div className="flex shrink-0 items-center justify-between py-1 pr-2 pl-5">
              <Dialog.Title className="text-lg font-semibold tracking-tight">Mer</Dialog.Title>
              <Dialog.Close render={<Button variant="ghost" size="icon" className="size-11" aria-label="Stäng" />}>
                <X aria-hidden="true" />
              </Dialog.Close>
            </div>
            <ul className="grid min-h-0 grid-cols-2 gap-2 overflow-y-auto overscroll-contain px-4 pb-3">
              {moreLinks.map(({ label, icon: Icon, ...target }) => {
                const count = counts[target.to] ?? 0;
                return (
                  <li key={target.to}>
                    <Link {...target} activeOptions={navActiveOptions} className="sheet-tile">
                      <Icon aria-hidden="true" className="size-5 text-primary" />
                      <span className="min-w-0 flex-1 text-sm leading-snug font-medium">{label}</span>
                      {count > 0 && <>
                        <Badge variant="secondary" className="min-w-5 px-1.5 tabular-nums" aria-hidden="true">{count}</Badge>
                        <span className="sr-only">{countLabel(target.to, count)}</span>
                      </>}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="shrink-0 border-t px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{accountActions}</div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </nav>
  );
}

/** The sidebar a wide screen uses to move around. */
function SideNav({ accountActions }: { accountActions: ReactNode }) {
  const counts = useNavCounts(true);
  const renderLink = ({ label, icon: Icon, ...target }: NavLink) => {
    const count = counts[target.to] ?? 0;
    return (
      <li key={target.to}>
        <Link {...target} activeOptions={navActiveOptions} className="side-link">
          <Icon aria-hidden="true" className="size-5" />
          <span className="min-w-0 flex-1">{label}</span>
          {count > 0 && <>
            <Badge variant="secondary" className="min-w-5 px-1.5 tabular-nums" aria-hidden="true">{count}</Badge>
            <span className="sr-only">{countLabel(target.to, count)}</span>
          </>}
        </Link>
      </li>
    );
  };
  return (
    <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r bg-card md:flex lg:w-64">
      <div className="flex items-center gap-2 px-5 pt-5 pb-4">
        <Link to="/" className="text-lg font-semibold tracking-tight">Klokkylen</Link>
        <Badge variant="secondary">Beta</Badge>
      </div>
      <nav aria-label="Huvudmeny" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
        <ul className="grid gap-1">{primaryLinks.map(renderLink)}</ul>
        <hr className="my-3" />
        <ul className="grid gap-1">{moreLinks.map(renderLink)}</ul>
      </nav>
      <div className="border-t px-4 py-3">{accountActions}</div>
    </aside>
  );
}

function AccountActions({ name, pending, error, onSignOut }: {
  name: string | null;
  pending: boolean;
  error: string | undefined;
  onSignOut: () => void;
}) {
  return (
    <div className="grid min-w-0 gap-1 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        {name && <span className="min-w-0 wrap-anywhere text-muted-foreground">{name}</span>}
        <Button variant="ghost" className="ml-auto h-11" disabled={pending} onClick={onSignOut}>
          {pending ? "Loggar ut…" : "Logga ut"}
        </Button>
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
  );
}

export function AppLayout() {
  const location = useLocation();
  const { data: session } = useQuery(sessionQuery);
  const client = useQueryClient();
  const logout = useMutation({
    mutationFn: () => signOut(client),
    onSuccess: () => window.location.replace("/?hub=signed-out"),
  });

  const router = useRouter();
  const routeSession = rootRoute.useRouteContext({ select: (context) => context.session });
  const renewalHref = hubSignInHref(location.href);
  const accessChanged = !sameSessionScope(routeSession, session);

  useEffect(() => {
    if (accessChanged) void router.invalidate();
  }, [accessChanged, router]);

  if (accessChanged) return <p role="status" className="layout-width py-6">Kontrollerar inloggningen…</p>;

  if (!session) {
    return (
      <main className="layout-width pt-10 pb-10 sm:pt-16">
        <SignInPage />
      </main>
    );
  }

  const accountActions = <AccountActions name={session.name} pending={logout.isPending}
    error={logout.error?.message} onSignOut={() => logout.mutate()} />;

  return (
    <div className={session.admin ? "md:flex" : undefined}>
      {session.admin && <SideNav accountActions={accountActions} />}
      <div className="min-w-0 flex-1">
      <header className={cn("sticky top-0 z-20 border-b bg-card", session.admin && "md:hidden")}>
        <div className="layout-width flex items-center justify-between gap-2 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Link to="/" className="truncate text-base font-semibold tracking-tight">Klokkylen</Link>
            <Badge variant="secondary">Beta</Badge>
          </div>
          {!session.admin && accountActions}
        </div>
      </header>
      <main className={cn("layout-width pt-6 sm:pt-10", session.admin ? "pb-28 md:pb-10" : "pb-10")}>
        {session.renewalRequired && (
          <Alert className="mb-6">
            <AlertTitle>Din CSK Hub-inloggning har gått ut. Förnya den för att fortsätta administrera.</AlertTitle>
            <Button variant="link" className="w-fit px-0" nativeButton={false}
              render={<a href={renewalHref} onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                void router.navigate({ href: renewalHref, reloadDocument: true });
              }} />}>Förnya inloggningen</Button>
          </Alert>
        )}
        <Outlet />
      </main>
      </div>
      {session.admin && <TabBar accountActions={accountActions} />}
    </div>
  );
}
