import type { BottleRunning, Running } from "./running";

/** Record kinds that post stock movements. Later kinds add a rule here and nothing else in the re-posting loop. */
export type PostingKind = "stock-purchase" | "stock-count" | "waste" | "representation" | "bottle-emptying";

/**
 * What a record line states, as saved on the line. A Stock count line states the counted quantity and the cost a
 * surplus falls back to when the drink has no average cost: the Opening stock cost or Förvalt inköpspris when the
 * count was saved, or null when neither was known.
 */
export type StatedLine = { quantity: number; unitCostMinor: number | null };

/** A movement's signed quantity and unit cost. */
export type MovementInput = { quantity: number; unitCostMinor: number };

/**
 * Derives a line's movement from the product's running balance just before it and, for liquor, the state of the
 * bottle it moves. Posting and every re-post call the same rule, so a movement that depends on earlier stock is
 * recalculated when earlier history changes. A Stock count, for example, posts `counted − balance before` and so
 * keeps its counted quantity.
 */
export type MovementRule = (line: StatedLine, before: Running, bottle: BottleRunning | null) => MovementInput;

type PostingRule = {
  movement: MovementRule;
  /** At the same effective time a kind with higher precedence posts later, so a count overrides arrivals. */
  precedence: number;
};

/**
 * A drink has an average cost once something has arrived. Stock on hand always has one; without stock, an average
 * above 0 is kept from earlier arrivals.
 */
function hasAverageCost({ balance, averageCostMinor }: Running) {
  return balance > 0 || averageCostMinor > 0;
}

/**
 * A Stock count asserts the counted quantity, so it moves `counted − balance before`. A surplus is valued at the
 * average cost, falling back to the line's stated cost, then 0 (flagged in reads); a shortfall leaves at the average.
 */
const countMovement: MovementRule = ({ quantity: counted, unitCostMinor: fallback }, before, bottle) => {
  if (bottle) return { quantity: counted - bottle.remainingMl, unitCostMinor: bottle.costPerMlMinor };

  const quantity = counted - before.balance;
  const surplusCost = hasAverageCost(before) ? before.averageCostMinor : fallback ?? 0;
  return { quantity, unitCostMinor: quantity > 0 ? surplusCost : before.averageCostMinor };
};

function liquorBottle(bottle: BottleRunning | null) {
  if (!bottle) throw new Error("A liquor movement needs a bottle.");
  return bottle;
}

/** Drinks leaving stock use the average unit cost or the bottle’s own cost per ml. */
const writeOff: PostingRule = {
  movement: ({ quantity }, before, bottle) => ({
    quantity: -quantity, unitCostMinor: bottle?.costPerMlMinor ?? before.averageCostMinor,
  }),
  precedence: 0,
};

export const postingRules: Record<PostingKind, PostingRule> = {
  // A liquor bottle arrives full, at its own cost per ml.
  "stock-purchase": {
    movement: ({ quantity, unitCostMinor }, _before, bottle) => bottle
      ? { quantity: bottle.volumeMl, unitCostMinor: bottle.costPerMlMinor }
      : { quantity, unitCostMinor: unitCostMinor ?? 0 },
    precedence: 0,
  },
  "stock-count": { movement: countMovement, precedence: 1 },
  waste: writeOff,
  representation: writeOff,
  // Töm takes the bottle down to 0 ml whatever earlier history left in it.
  "bottle-emptying": {
    movement: (_line, _before, bottle) => {
      const { remainingMl, costPerMlMinor } = liquorBottle(bottle);
      return { quantity: -remainingMl, unitCostMinor: costPerMlMinor };
    },
    precedence: 1,
  },
};

export function isPostingKind(kind: string): kind is PostingKind {
  return Object.hasOwn(postingRules, kind);
}
