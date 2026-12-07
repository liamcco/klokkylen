import type { ProductDetails } from "../../../../shared/catalogue";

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
