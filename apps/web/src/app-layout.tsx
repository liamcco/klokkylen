import { Dialog } from "@base-ui/react/dialog";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link, Outlet, useLocation, useRouter } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import { hubSignInHref, sessionQuery, signOut } from "~/auth/api";
import { SignInPage } from "~/auth/sign-in-page";
import { readInventorySearch } from "~/inventory/search";
import { pendingReportsQuery } from "~/reports/api";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Badge } from "~/shared/ui/badge";
import { Button } from "~/shared/ui/button";
import { wishesQuery } from "~/wishes/api";

const rootRoute = getRouteApi("__root__");

const adminNavLinks = [
  { to: "/", label: "Kyl" },
  { to: "/admin/products", label: "Produktkatalog" },
  { to: "/admin/stock-records", label: "Inventeringar och inköp" },
  { to: "/admin/reports", label: "Rapporter" },
  { to: "/admin/wishlist", label: "Önskemål" },
  { to: "/admin/liquor", label: "Sprit" },
  { to: "/admin/inventory", label: "Lager", search: (search: Record<string, unknown>) => readInventorySearch({ view: search.view }) },
  { to: "/admin/events", label: "Händelselogg", search: { range: "all" } },
] as const;
const navActiveOptions = { exact: true, includeSearch: false };

function AdminMenu({ name }: { name: string | null }) {
  const [open, setOpen] = useState(false);
  const reports = useQuery({ ...pendingReportsQuery, enabled: open, refetchInterval: false });
  const wishes = useQuery({ ...wishesQuery, enabled: open, refetchInterval: false });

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
            {adminNavLinks.map(({ label, ...link }) => {
              const count = link.to === "/admin/reports" ? reports.data?.length
                : link.to === "/admin/wishlist" ? wishes.data?.length : undefined;
              return (
                <Link key={link.to} {...link} preload="render" activeOptions={navActiveOptions}
                  className="nav-link gap-2" onClick={closeOnLinkClick}>
                  {label}
                  {Boolean(count) && <>
                    <Badge variant="secondary" className="ml-auto min-w-5 px-1.5 tabular-nums" aria-hidden="true">{count}</Badge>
                    <span className="sr-only">{count} {link.to === "/admin/reports" ? "väntande" : "aktiva"}</span>
                  </>}
                </Link>
              );
            })}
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

export function AppLayout() {
  const location = useLocation();
  const { data: session } = useQuery(sessionQuery);

  const router = useRouter();
  const routeSession = rootRoute.useRouteContext({ select: (context) => context.session });
  const renewalHref = hubSignInHref(location.href);
  const accessChanged = routeSession?.accountId !== session?.accountId
    || Boolean(routeSession?.admin && session && !session.admin && !session.renewalRequired);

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

  return (
    <>
      <header className="sticky top-0 z-20 border-b bg-card">
        <div className="layout-width flex items-center justify-between gap-2 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Link to="/" className="truncate text-base font-semibold tracking-tight">Klokkylen</Link>
            <Badge variant="secondary">Beta</Badge>
          </div>
          {session.admin ? <AdminMenu name={session.name} /> : <AccountActions name={session.name} />}
        </div>
      </header>
      <main className="layout-width pt-6 pb-10 sm:pt-10">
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
    </>
  );
}

async function signOutAndReturn() {
  await signOut();
  window.location.replace("/?hub=signed-out");
}
