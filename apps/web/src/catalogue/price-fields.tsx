import { useState } from "react";
import { decimal } from "~/shared/form-validation";
import { Button } from "~/shared/ui/button";
import { DatePicker } from "~/shared/ui/date-picker";
import { FormField, FormInput, type StringField } from "~/shared/ui/form-field";

export const sellingPriceError = (value: string) => decimal(value, {
  label: "ett försäljningspris", required: true, max: 21474836.47,
});

export function SellingPriceInput({ field, label = "Försäljningspris (SEK)" }: { field: StringField; label?: string }) {
  return <FormInput field={field} label={label} control={{ inputMode: "decimal", maxLength: 11, "aria-required": true }} />;
}

export function PriceFields({ amount, date, defaultDate, editing, label }: {
  amount: StringField;
  date: StringField;
  defaultDate: string;
  editing?: boolean;
  label?: string;
}) {
  const [choosingDate, setChoosingDate] = useState(false);

  return (
    <div className="grid gap-2">
      <SellingPriceInput field={amount} label={label} />
      {choosingDate && <FormField field={date} label="Gäller från">
        {(control) => <DatePicker {...control} value={date.state.value} onChange={date.handleChange} />}
      </FormField>}
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        {!choosingDate && !editing && <span className="text-muted-foreground">Gäller från i dag</span>}
        <Button type="button" variant="link" size="sm" className="px-0" aria-expanded={choosingDate}
          onClick={() => {
            date.handleChange(defaultDate);
            setChoosingDate(!choosingDate);
          }}>
          {choosingDate ? (editing ? "Behåll ursprungligt datum" : "Använd dagens datum") : "Välj ett annat datum"}
        </Button>
      </div>
    </div>
  );
}
