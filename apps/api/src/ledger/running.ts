/** A product's running balance and moving-average purchase cost after a stock movement. */
export type Running = { balance: number; averageCostMinor: number; averageCostKnown: boolean };

export const emptyRunning: Running = { balance: 0, averageCostMinor: 0, averageCostKnown: false };

/**
 * Applies one movement. Arrivals average their cost into the stock on hand; when nothing is on hand the
 * arrival's own cost becomes the average. Outgoing movements keep the average.
 */
export function applyMovement({ balance, averageCostMinor, averageCostKnown }: Running, quantity: number, unitCostMinor: number, costKnown: boolean): Running {
  const after = balance + quantity;
  if (quantity <= 0) return { balance: after, averageCostMinor, averageCostKnown };
  if (balance <= 0) return { balance: after, averageCostMinor: unitCostMinor, averageCostKnown: costKnown };
  return { balance: after, averageCostMinor: (balance * averageCostMinor + quantity * unitCostMinor) / after, averageCostKnown: averageCostKnown || costKnown };
}

/** A liquor bottle's remaining ml, with the volume and cost per ml it keeps for life. */
export type BottleRunning = { remainingMl: number; volumeMl: number; costPerMlMinor: number };

/**
 * A liquor product's running balance: the sum of its bottles' remaining ml, at the average cost per ml of what
 * remains on hand. Negative fills affect the balance but have no liquor on hand to value.
 */
export function liquorRunning(bottles: Iterable<BottleRunning>): Running {
  let balance = 0;
  let onHandMl = 0;
  let value = 0;
  for (const { remainingMl, costPerMlMinor } of bottles) {
    balance += remainingMl;
    if (remainingMl > 0) {
      onHandMl += remainingMl;
      value += remainingMl * costPerMlMinor;
    }
  }
  return { balance, averageCostMinor: onHandMl > 0 ? value / onHandMl : 0, averageCostKnown: true };
}
