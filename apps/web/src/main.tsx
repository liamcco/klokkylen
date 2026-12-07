import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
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
      <p role="status">
        {health.isFetching
          ? "Checking database connection…"
          : health.isSuccess
            ? "Database connected"
            : "Database connection unavailable"}
      </p>
      <button type="button" disabled={health.isFetching} onClick={() => void health.refetch()}>
        Check connection
      </button>
    </main>
  );
}

const queryClient = new QueryClient();
const rootRoute = createRootRoute();
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home });
const router = createRouter({ routeTree: rootRoute.addChildren([homeRoute]) });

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
