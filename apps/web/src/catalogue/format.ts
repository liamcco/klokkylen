import type { Price } from "../../../../shared/catalogue";

const currency = new Intl.NumberFormat("en", { style: "currency", currency: "SEK", currencyDisplay: "code" });
export const formatPrice = (amountMinor: number) => currency.format(amountMinor / 100);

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
