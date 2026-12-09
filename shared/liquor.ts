import type { Product } from "./catalogue";

export const maxLiquorBottlesPerEntry = 1000;

export type LiquorProduct = Pick<Product, "id" | "name" | "imageUrl" | "tags"> & {
  opened: number;
  unopened: number;
  hasOpeningStock: boolean;
  hasBottleHistory: boolean;
  hasPastStock: boolean;
};

export type BottleState = {
  openedAt: string | null;
  emptiedAt: string | null;
  costMinor: number | null;
};

export type BottleAction = "open" | "empty";
export type BottleCorrection = "reverse-opening" | "correct-emptying" | "restore" | "set-cost";

export type LiquorBottle = BottleState & {
  id: string;
  arrivedAt: string;
  recordedBy: string | null;
  stockPurchaseId: string | null;
  stockPurchaseLineId: string | null;
  removedStockPurchaseLineId: string | null;
  origin: "stock-purchase" | "opening-stock" | "stock-count";
  removedAt: string | null;
  revision: number;
  history: {
    revision: number;
    action: BottleAction | BottleCorrection | "remove";
    previous: BottleState;
    reason: string | null;
    recordedAt: string;
    recordedBy: string | null;
  }[];
};
