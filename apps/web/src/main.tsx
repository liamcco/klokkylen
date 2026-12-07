import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, Link, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { CataloguePage } from "./catalogue/catalogue-page";
import "./styles.css";

async function checkDatabase(signal: AbortSignal) {
  const response = await fetch("/api/health", { signal });
  if (!response.ok) {
    throw new Error("Health check failed");
  }

  const health = await response.json();
  if (health.status !== "ready") {
    throw new Error("Unexpected health response");
  }
  return "ready";
}

function Home() {
  const health = useQuery({
    queryKey: ["database-health"],
    queryFn: ({ signal }) => checkDatabase(signal),
    retry: false,
  });

  return (
    <main>
      <h1>Klokkylen</h1>
      <Link to="/admin/products" className="mt-4 inline-block font-semibold text-primary underline underline-offset-4">
        Product catalogue
      </Link>
      <Alert
        className="my-4"
        role="status"
        variant={health.isError && !health.isFetching ? "destructive" : "default"}
      >
        <AlertTitle>
          {health.isFetching
            ? "Checking database connection…"
            : health.isSuccess
              ? "Database connected"
              : "Database connection unavailable"}
        </AlertTitle>
      </Alert>
      <Button type="button" disabled={health.isFetching} onClick={() => void health.refetch()}>
        Check connection
      </Button>
    </main>
  );
}

const queryClient = new QueryClient();
const rootRoute = createRootRoute();
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home });
const catalogueRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin/products",
  component: CataloguePage,
});
const router = createRouter({ routeTree: rootRoute.addChildren([homeRoute, catalogueRoute]) });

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
