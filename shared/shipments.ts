import type { ProductDetails } from "./catalogue";

export function isShipmentProduct({ kind, container }: Pick<ProductDetails, "kind" | "container">) {
  return kind === "liquor" || container === "can";
}

export type ShipmentLine = {
  id?: string;
  productId: string;
  quantity: number;
  unitsPerPack: number | null;
  netAmountMinor: number;
  pantMinor: number | null;
  note: string | null;
};

export type ShipmentReceipt = {
  arrivedAt: string;
  receiptTotalMinor: number | null;
  receiptNote: string | null;
  lines: ShipmentLine[];
};

export type ShipmentSummary = {
  id: string;
  arrivedAt: string;
  savedAt: string;
  revision: number;
};

export type Shipment = ShipmentReceipt & ShipmentSummary & {
  savedBy: string | null;
  lines: (ShipmentLine & { id: string })[];
  inventoryAtArrival: InventoryValue[];
  audit: {
    revision: number;
    reason: string;
    recordedAt: string;
    recordedBy: string | null;
    previousReceipt: ShipmentReceipt | null;
    previousInventory: {
      values: InventoryValue[];
      counts: {
        countId: string;
        productId: string;
        countedAt: string;
        expectedQuantity: number | null;
        inferredSales: number;
        stockAdjustment: number;
      }[];
    };
  }[];
};

export type InventoryValue = {
  productId: string;
  at: string;
  quantity: number;
  purchaseValueMinor: number | null;
  sellingValueMinor: number | null;
};

export function shipmentUnits(line: Pick<ShipmentLine, "quantity" | "unitsPerPack">) {
  return line.quantity * (line.unitsPerPack ?? 1);
}

export const defaultCanPantMinor = 200;

export function canPant(line: Pick<ShipmentLine, "quantity" | "unitsPerPack">, rate = defaultCanPantMinor) {
  return shipmentUnits(line) * rate;
}

export function recordedReceiptAmount(receipt: {
  lines: readonly Pick<ShipmentLine, "netAmountMinor" | "pantMinor">[];
}) {
  return receipt.lines.reduce((total, line) => total + line.netAmountMinor + (line.pantMinor ?? 0), 0);
}
