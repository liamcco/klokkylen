import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import type { ProductDetails } from "@klokkylen/contracts/catalogue";
import { cn } from "~/shared/utils";

type ProductArtProps = Pick<ProductDetails, "container" | "imageUrl"> & {
  className?: string;
  warnOnError?: boolean;
  loading?: "eager" | "lazy";
  fetchPriority?: "auto" | "low";
};

export function ProductArt({ imageUrl, container, ...imageProps }: ProductArtProps) {
  return imageUrl
    ? <LinkedProductArt key={imageUrl} imageUrl={imageUrl} {...imageProps} />
    : <DrinkArt container={container} className={imageProps.className} />;
}

function LinkedProductArt({ imageUrl, className, warnOnError, loading = "lazy", fetchPriority }: Omit<ProductArtProps, "container" | "imageUrl"> & {
  imageUrl: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!failed) {
    return <img src={imageUrl} alt="" loading={loading} fetchPriority={fetchPriority} referrerPolicy="no-referrer"
      className={cn("object-contain object-bottom", className)} onError={() => setFailed(true)} />;
  }

  return (
    <>
      <DrinkArt container="bottle" className={className} />
      {warnOnError && (
        <span title="Produktbilden kunde inte läsas in" className="absolute -top-1 -right-1 rounded-full bg-card p-0.5 text-amber-700">
          <TriangleAlert className="size-3.5" aria-hidden="true" />
          <span className="sr-only">Produktbilden kunde inte läsas in</span>
        </span>
      )}
    </>
  );
}

export function DrinkArt({ container, className }: { container: ProductDetails["container"]; className?: string }) {
  return container === "can" ? (
    <svg className={className} viewBox="0 0 40 72" aria-hidden="true">
      <rect x="4" y="6" width="32" height="62" rx="5" fill="currentColor" />
      <rect x="7" y="2" width="26" height="6" rx="2" fill="#c7cdd1" />
      <rect x="4" y="62" width="32" height="6" rx="3" fill="#b8bfc4" />
      <rect x="4" y="27" width="32" height="16" fill="#fff" opacity=".7" />
      <rect x="8" y="10" width="4" height="48" rx="2" fill="#fff" opacity=".25" />
    </svg>
  ) : (
    <svg className={className} viewBox="0 0 40 92" aria-hidden="true">
      <rect x="15" y="2" width="10" height="6" rx="1" fill="#b8bfc4" />
      <path d="M15 8h10v14c0 6 11 10 11 20v44a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V42c0-10 11-14 11-20z" fill="currentColor" />
      <rect x="4" y="54" width="32" height="16" fill="#fff" opacity=".7" />
      <rect x="8" y="44" width="4" height="40" rx="2" fill="#fff" opacity=".25" />
    </svg>
  );
}
