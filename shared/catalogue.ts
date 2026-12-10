export const productKinds = ["unit", "liquor"] as const;
export const shelves = ["beer", "cider-seltzer", "alcohol-free", "other"] as const;
export const containers = ["can", "bottle"] as const;
export const maxProductImageUrlLength = 4096;
export const maxProductUrlLength = 4096;
export const maxProductDescriptionLength = 500;
export const maxProductTagLength = 80;
export const maxProductTags = 100;
export const defaultLiquorSellingPriceMinor = 2000;

export function productTagKey(name: string) {
  return name.trim().normalize().toLowerCase();
}

export type ProductDetails = {
  name: string;
  description: string | null;
  kind: (typeof productKinds)[number];
  shelf: (typeof shelves)[number] | null;
  container: (typeof containers)[number] | null;
  volumeMl: number | null;
  alcoholByVolume: number | null;
  imageUrl: string | null;
  productUrl: string | null;
  /** Catalogue default for a future stock purchase, in SEK minor units per container excluding pant. */
  purchasePriceMinor: number | null;
  /** Units at or below which a unit drink is listed in Att köpa. */
  minLevel: number | null;
  /** Units to restock up to; Att köpa suggests par minus balance. */
  parLevel: number | null;
  barcodes: string[];
  tags: string[];
};

export function productImageSource(kind: ProductDetails["kind"], alcoholByVolume: number | null) {
  return kind === "liquor" || (alcoholByVolume ?? 0) > 0 ? "Systembolaget" : "ICA";
}

export const openFoodFactsImagePrefix = "https://images.openfoodfacts.org/images/products/";

function isSystembolagetCdnImage(url: URL | null) {
  return url?.origin === "https://product-cdn.systembolaget.se" && !url.username && !url.password &&
    /^\/productimages\/(\d+)\/\1_\d+\.webp$/.test(url.pathname);
}

export function matchesProductImageSource(url: URL, source: ReturnType<typeof productImageSource>) {
  const valid = source === "ICA"
    ? url.origin === "https://assets.icanet.se" && url.pathname.startsWith("/images/") && url.pathname.length > 8
    : isSystembolagetCdnImage(url) || (
      url.origin === "https://www.systembolaget.se" && /^\/_next\/image\/?$/.test(url.pathname) &&
      isSystembolagetCdnImage(URL.parse(url.searchParams.get("url") ?? ""))
    );
  return valid || (url.href.startsWith(openFoodFactsImagePrefix) && url.pathname.length > 16);
}

export type Product = ProductDetails & {
  id: string;
  active: boolean;
  currentPriceMinor: number | null;
  expectedStock: number | null;
};

export type Price = {
  amountMinor: number;
  effectiveDate: string;
};

export type PriceCorrection = {
  revision: number;
  previousAmountMinor: number;
  previousEffectiveDate: string;
  reason: string;
  correctedBy: string | null;
  correctedAt: string;
};

export type CatalogueChange = {
  id: string;
  action: "register" | "edit" | "activate" | "deactivate" | "purchase-price";
  recordedAt: string;
  recordedBy: string | null;
};

export type PriceEntry = Price & {
  id: string;
  revision: number;
  createdAt: string;
  createdBy: string | null;
  corrections: PriceCorrection[];
};

export type ProductList = { products: Product[]; today: string };

export function stockAvailability(quantity: number) {
  if (quantity >= 4) return "In stock";
  return quantity > 0 ? "Low stock" : "Sold out";
}

export type FridgeDrink = Pick<Product, "id" | "name" | "description" | "productUrl" | "currentPriceMinor" | "volumeMl" | "alcoholByVolume" | "imageUrl" | "tags"> & {
  reportedEmpty: boolean;
  heartCount: number;
  hearted: boolean;
  availability: ReturnType<typeof stockAvailability>;
  shelf: NonNullable<Product["shelf"]>;
  container: NonNullable<Product["container"]>;
};

/** Product fields suggested by Open Food Facts for a scanned barcode. Any of them may be unknown. */
export type BarcodeSuggestion = Pick<ProductDetails, "volumeMl" | "alcoholByVolume" | "imageUrl" | "container" | "shelf"> & {
  name: string | null;
};
