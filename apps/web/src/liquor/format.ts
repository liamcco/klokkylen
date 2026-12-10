const bottlePlural = new Intl.PluralRules("sv-SE");
const bottleCount = new Intl.NumberFormat("sv-SE");
const centilitres = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 1 });

export function formatBottleCount(quantity: number, state: "opened" | "unopened") {
  const singular = bottlePlural.select(quantity) === "one";
  const label = state === "opened"
    ? singular ? "öppnad" : "öppnade"
    : singular ? "oöppnad" : "oöppnade";
  return `${bottleCount.format(quantity)} ${label}`;
}

/** Liquor is stored in ml and shown in cl. */
export function formatCentilitres(ml: number) {
  return `${centilitres.format(ml / 10)} cl`;
}

/** How full a bottle is, in whole percent. */
export function fillPercent(remainingMl: number, volumeMl: number) {
  return Math.round(Math.min(Math.max(remainingMl / volumeMl, 0), 1) * 100);
}

export function bottleLabel(id: string) {
  return `Flaska ${id.slice(-6)}`;
}
