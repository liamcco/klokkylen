export const inventoryViews = ["drinks", "liquor"] as const;
export type InventoryView = (typeof inventoryViews)[number];

export const inventoryViewLabels: Record<InventoryView, string> = { drinks: "Burkar och flaskor", liquor: "Sprit" };

export type InventoryFigures = {
  purchaseValueMinor: number;
  sellingValueMinor: number;
  averagePurchasePriceMinor: number | null;
  stockSize: number;
  unknownCost: number;
  missingSellingPrice: number;
  unknownMeasurements: number;
};

export type InventoryValuation = {
  at: string;
  negativeBalances: { productId: string; name: string; kind: "unit" | "liquor"; quantity: number }[];
  knownPurchaseValueMinor: number;
  drinkPurchaseValueMinor: number;
  liquorPurchaseValueMinor: number;
  unknownCostUnits: number;
  unknownCostBottles: number;
  sellingValueMinor: number;
  inventory: Record<InventoryView, InventoryFigures>;
};
