/** A product's running balance and moving-average purchase cost after a stock movement. */
export type Running = { balance: number; averageCostMinor: number };

export const emptyRunning: Running = { balance: 0, averageCostMinor: 0 };

/**
 * Applies one movement. Arrivals average their cost into the stock on hand; when nothing is on hand the
 * arrival's own cost becomes the average. Outgoing movements keep the average.
 */
export function applyMovement({ balance, averageCostMinor }: Running, quantity: number, unitCostMinor: number): Running {
  const after = balance + quantity;
  if (quantity <= 0) return { balance: after, averageCostMinor };
  if (balance <= 0) return { balance: after, averageCostMinor: unitCostMinor };
  return { balance: after, averageCostMinor: (balance * averageCostMinor + quantity * unitCostMinor) / after };
}
