import type { Running } from "./running";

/** Record kinds that post stock movements. Later kinds add a rule here and nothing else in the re-posting loop. */
export type PostingKind = "stock-purchase";

/** What a record line states, as saved on the line. */
export type StatedLine = { quantity: number; unitCostMinor: number | null };

/** A movement's signed quantity and unit cost. */
export type MovementInput = { quantity: number; unitCostMinor: number };

/**
 * Derives a line's movement from the product's running balance just before it. Posting and every re-post call
 * the same rule, so a movement that depends on earlier stock is recalculated when earlier history changes. A
 * Stock count, for example, posts `counted − balance before` and so keeps its counted quantity.
 */
export type MovementRule = (line: StatedLine, before: Running) => MovementInput;

type PostingRule = {
  movement: MovementRule;
  /** At the same effective time a kind with higher precedence posts later, so a count overrides arrivals. */
  precedence: number;
};

export const postingRules: Record<PostingKind, PostingRule> = {
  "stock-purchase": {
    movement: ({ quantity, unitCostMinor }) => ({ quantity, unitCostMinor: unitCostMinor ?? 0 }),
    precedence: 0,
  },
};

export function isPostingKind(kind: string): kind is PostingKind {
  return Object.hasOwn(postingRules, kind);
}
