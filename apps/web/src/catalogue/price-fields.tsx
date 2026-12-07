import { useState } from "react";
import type { Price } from "../../../../shared/catalogue";
import { Button } from "~/shared/ui/button";

export function PriceFields({ today, price }: { today: string; price?: Price }) {
  const [choosingDate, setChoosingDate] = useState(false);
  const defaultDate = price?.effectiveDate ?? today;

  return (
    <div className="grid gap-2">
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
      {choosingDate ? (
        <label>
          Effective date
          <input name="effectiveDate" type="date" required max="9999-12-31" defaultValue={defaultDate} />
        </label>
      ) : (
        <input type="hidden" name="effectiveDate" value={defaultDate} />
      )}
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        {!choosingDate && !price && <span className="text-muted-foreground">Applies today</span>}
        <Button
          type="button"
          variant="link"
          size="sm"
          className="px-0"
          aria-expanded={choosingDate}
          onClick={() => setChoosingDate(!choosingDate)}
        >
          {choosingDate ? (price ? "Keep the original date" : "Use today's date") : "Choose a different date"}
        </Button>
      </div>
    </div>
  );
}
