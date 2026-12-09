import { format, parseISO } from "date-fns";
import { sv } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "./button";
import { Calendar } from "./calendar";
import { Input } from "./input";
import { Label } from "./label";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

export function DatePicker({ id, value, onChange, placeholder, min, max }: {
  id: string;
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  min?: string;
  max?: string;
}) {
  const [open, setOpen] = useState(false);
  const date = value ? parseISO(value) : undefined;
  const disabled = [
    ...(min ? [{ before: parseISO(min) }] : []),
    ...(max ? [{ after: parseISO(max) }] : []),
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button id={id} type="button" variant="outline" aria-describedby={id + "-value"}
        className="h-11 w-full justify-start px-3 text-left font-normal" />}>
        <CalendarDays aria-hidden="true" />
        <span id={id + "-value"} className="min-w-0 whitespace-normal">
          {date ? format(date, "PPP", { locale: sv }) : placeholder}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Välj datum" className="w-auto border bg-card p-0 text-card-foreground">
        <Calendar mode="single" required selected={date} defaultMonth={date} disabled={disabled} locale={sv} autoFocus
          labels={{
            labelPrevious: () => "Föregående månad",
            labelNext: () => "Nästa månad",
            labelNav: () => "Kalendernavigering",
            labelDayButton: (day, { today, selected }) =>
              [today && "I dag", format(day, "PPPP", { locale: sv }), selected && "valt datum"].filter(Boolean).join(", "),
          }}
          onSelect={(selected) => {
            onChange(format(selected, "yyyy-MM-dd"));
            setOpen(false);
          }} />
      </PopoverContent>
    </Popover>
  );
}

export function DateTimeField({ name, label, defaultValue, onEdit }: {
  name: string;
  label: string;
  defaultValue: string;
  onEdit?: () => void;
}) {
  const id = useId();
  const [date, setDate] = useState(defaultValue.slice(0, 10));
  const [time, setTime] = useState(defaultValue.slice(11));

  return (
    <fieldset className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="min-w-0">
        <Label htmlFor={id + "-date"} className="sr-only">Datum</Label>
        <DatePicker id={id + "-date"} value={date} onChange={(value) => { setDate(value); onEdit?.(); }} />
      </div>
      <div>
        <Label htmlFor={id + "-time"} className="sr-only">Tid</Label>
        <Input id={id + "-time"} className="h-11 w-24 tabular-nums" type="time" step={1}
          lang="sv-SE" required value={time} onChange={(event) => { setTime(event.target.value); onEdit?.(); }} />
      </div>
      <input type="hidden" name={name} value={`${date}T${time}`} />
    </fieldset>
  );
}
