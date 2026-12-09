import { createFileRoute } from "@tanstack/react-router";
import { wishesQuery } from "~/wishes/api";
import { WishlistPage } from "~/wishes/wishlist-page";

export const Route = createFileRoute("/admin/wishlist")({
  loader: async ({ context: { queryClient, session } }) => {
    if (session?.admin) await queryClient.ensureQueryData({ ...wishesQuery, revalidateIfStale: true });
  },
  component: WishlistPage,
});
