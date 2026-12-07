export const productKinds = ["unit", "liquor"] as const;
export const shelves = ["beer", "cider-seltzer", "alcohol-free", "other"] as const;
export const containers = ["can", "bottle"] as const;

export type ProductDetails = {
  name: string;
  kind: (typeof productKinds)[number];
  shelf: (typeof shelves)[number] | null;
  container: (typeof containers)[number] | null;
  volumeMl: number | null;
  alcoholByVolume: number | null;
  barcodes: string[];
};

export type Product = ProductDetails & {
  id: string;
  active: boolean;
  currentPriceMinor: number | null;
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

export type PriceEntry = Price & {
  id: string;
  revision: number;
  createdAt: string;
  corrections: PriceCorrection[];
};

export type ProductList = { products: Product[]; today: string };

export type FridgeDrink = Pick<Product, "id" | "name" | "currentPriceMinor" | "volumeMl" | "alcoholByVolume"> & {
  shelf: NonNullable<Product["shelf"]>;
  container: NonNullable<Product["container"]>;
};
