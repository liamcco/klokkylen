const bottlePlural = new Intl.PluralRules("sv-SE");
const bottleCount = new Intl.NumberFormat("sv-SE");

export function formatBottleCount(quantity: number, state: "opened" | "unopened") {
  const singular = bottlePlural.select(quantity) === "one";
  const label = state === "opened"
    ? singular ? "öppnad" : "öppnade"
    : singular ? "oöppnad" : "oöppnade";
  return `${bottleCount.format(quantity)} ${label}`;
}
