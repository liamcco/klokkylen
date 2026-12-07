import type { Price } from "../../../../shared/catalogue";

export function PriceFields({ today, price }: { today: string; price?: Price }) {
  return (
    <div className="grid gap-4 min-[420px]:grid-cols-2">
      <label>
        Selling price (SEK)
        <input
          name="amount"
          inputMode="decimal"
          maxLength={11}
          required
          defaultValue={price && (price.amountMinor / 100).toFixed(2)}
        />
      </label>
      <label>
        Effective date
        <input name="effectiveDate" type="date" required max="9999-12-31" defaultValue={price?.effectiveDate ?? today} />
      </label>
    </div>
  );
}
