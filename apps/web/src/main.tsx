import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CataloguePage } from "./catalogue/catalogue-page";
import { FridgePage } from "./fridge/fridge-page";
import "./styles.css";

const queryClient = new QueryClient();
const rootRoute = createRootRoute();
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: FridgePage });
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
