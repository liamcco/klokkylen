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

/** A liquor bottle's remaining ml, with the volume and cost per ml it keeps for life. */
export type BottleRunning = { remainingMl: number; volumeMl: number; costPerMlMinor: number };

/**
 * A liquor product's running balance: the sum of its bottles' remaining ml, at the average cost per ml of what
 * remains, since each bottle keeps its own cost. Bottles are summed in a fixed order so the result is repeatable.
 */
export function liquorRunning(bottles: Iterable<BottleRunning>): Running {
  let balance = 0;
  let value = 0;
  for (const { remainingMl, costPerMlMinor } of bottles) {
    balance += remainingMl;
    value += remainingMl * costPerMlMinor;
  }
  return { balance, averageCostMinor: balance > 0 ? value / balance : 0 };
}
