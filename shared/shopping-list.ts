import type { ProductDetails } from "./catalogue";

export type BelowMinimumDrink = {
  productId: string;
  name: string;
  kind: ProductDetails["kind"];
  balance: number;
  minLevel: number;
  parLevel: number | null;
  /** Par level minus balance, or null when the drink has no par level. */
  suggestedQuantity: number | null;
};

export type WishedProduct = {
  id: string;
  productNumber: string;
  productUrl: string;
  memberCount: number;
};

export type ShoppingList = {
  belowMinimum: BelowMinimumDrink[];
  wishes: WishedProduct[];
};
