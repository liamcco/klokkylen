import type { Price } from "@klokkylen/contracts/catalogue";

const currency = new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK", currencyDisplay: "code" });
const signedCurrency = new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK", currencyDisplay: "code", signDisplay: "exceptZero" });
export const formatPrice = (amountMinor: number) => currency.format(amountMinor / 100);
export const formatPriceChange = (amountMinor: number) => signedCurrency.format(amountMinor / 100);

const date = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeZone: "UTC" });
export const formatDate = (value: string) => date.format(new Date(`${value}T00:00:00Z`));

const measurement = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 2 });

export const formatDrinkVolume = (volumeMl: number) => `${measurement.format(volumeMl / 10)} cl`;

export function readOptionalDecimal(value: string, label: string, decimalPlaces: number) {
  const decimal = value.trim().replace(",", ".");
  if (!decimal) return null;
  if (!new RegExp(`^\\d+(\\.\\d{1,${decimalPlaces}})?$`).test(decimal)) {
    throw new Error(`Ange ${label} med högst ${decimalPlaces} decimal${decimalPlaces === 1 ? "" : "er"}.`);
  }
  return Number(decimal);
}

export function readPriceFields({ amount: value, effectiveDate }: { amount: string; effectiveDate: string }): Price {
  const amount = value.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
    throw new Error("Ange ett försäljningspris med högst två decimaler.");
  }
  const [whole, fraction = ""] = amount.split(".");
  return {
    amountMinor: Number(whole) * 100 + Number(fraction.padEnd(2, "0")),
    effectiveDate,
  };
}

export const shelfLabels = {
  beer: "Öl",
  "cider-seltzer": "Cider",
  "alcohol-free": "Alkoholfritt",
  other: "Övrigt",
};

export function drinkMeasurements({ volumeMl, alcoholByVolume }: {
  volumeMl: number | null;
  alcoholByVolume: number | null;
}) {
  return [
    volumeMl == null ? null : formatDrinkVolume(volumeMl),
    alcoholByVolume == null ? null : `${measurement.format(alcoholByVolume)} %`,
  ].filter(Boolean).join(" / ");
}
