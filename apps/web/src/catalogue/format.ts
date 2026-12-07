import type { Price } from "../../../../shared/catalogue";

const currency = new Intl.NumberFormat("en", { style: "currency", currency: "SEK", currencyDisplay: "code" });
export const formatPrice = (amountMinor: number) => currency.format(amountMinor / 100);

export function readOptionalDecimal(value: string, label: string, decimalPlaces: number) {
  const decimal = value.trim().replace(",", ".");
  if (!decimal) return null;
  if (!new RegExp(`^\\d+(\\.\\d{1,${decimalPlaces}})?$`).test(decimal)) {
    throw new Error(`Enter ${label} with up to ${decimalPlaces} decimal ${decimalPlaces === 1 ? "place" : "places"}.`);
  }
  return Number(decimal);
}

export function readPriceFields(data: FormData): Price {
  const amount = String(data.get("amount")).trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
    throw new Error("Enter a selling price with up to two decimal places.");
  }
  const [whole, fraction = ""] = amount.split(".");
  return {
    amountMinor: Number(whole) * 100 + Number(fraction.padEnd(2, "0")),
    effectiveDate: String(data.get("effectiveDate")),
  };
}

export const shelfLabels = {
  beer: "Beer",
  "cider-seltzer": "Cider & seltzer",
  "alcohol-free": "Alcohol-free",
  other: "Other",
};

export function drinkMeasurements({ volumeMl, alcoholByVolume }: {
  volumeMl: number | null;
  alcoholByVolume: number | null;
}) {
  return [
    volumeMl == null ? null : `${volumeMl / 10} cL`,
    alcoholByVolume == null ? null : `${alcoholByVolume}% ABV`,
  ].filter(Boolean).join(" / ");
}
