import { useId, useState } from "react";
import type { Price } from "@klokkylen/contracts/catalogue";
import { Button } from "~/shared/ui/button";
import { DatePicker } from "~/shared/ui/date-picker";
import { Field, FieldLabel } from "~/shared/ui/field";
import { Input } from "~/shared/ui/input";

export function PriceFields({ today, price, label = "Försäljningspris (SEK)" }: { today: string; price?: Price; label?: string }) {
  const id = useId();
  const [choosingDate, setChoosingDate] = useState(false);
  const defaultDate = price?.effectiveDate ?? today;
  const [date, setDate] = useState(defaultDate);

  return (
    <div className="grid gap-2">
      <Field>
        <FieldLabel htmlFor={id + "-amount"}>{label}</FieldLabel>
        <Input
          id={id + "-amount"}
          name="amount"
          inputMode="decimal"
          maxLength={11}
          required
          defaultValue={price && (price.amountMinor / 100).toFixed(2)}
        />
      </Field>
      {choosingDate ? (
        <Field>
          <FieldLabel htmlFor={id + "-date"}>Gäller från</FieldLabel>
          <DatePicker id={id + "-date"} value={date} onChange={setDate} />
        </Field>
      ) : null}
      <input type="hidden" name="effectiveDate" value={choosingDate ? date : defaultDate} />
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        {!choosingDate && !price && <span className="text-muted-foreground">Gäller från i dag</span>}
        <Button
          type="button"
          variant="link"
          size="sm"
          className="px-0"
          aria-expanded={choosingDate}
          onClick={() => {
            setDate(defaultDate);
            setChoosingDate(!choosingDate);
          }}
        >
          {choosingDate ? (price ? "Behåll ursprungligt datum" : "Använd dagens datum") : "Välj ett annat datum"}
        </Button>
      </div>
    </div>
  );
}
