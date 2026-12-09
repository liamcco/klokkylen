import { format, parseISO } from "date-fns";
import { sv } from "date-fns/locale";
import { CalendarDays, Clock } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "./button";
import { Calendar } from "./calendar";
import { Field, FieldError } from "./field";
import type { StringField } from "./form-field";
import { Label } from "./label";
import { NativeSelect, NativeSelectOption } from "./native-select";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

export function DatePicker({ id, value, onChange, placeholder, min, max, "aria-invalid": invalid, "aria-describedby": describedBy }: {
  id: string;
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  min?: string;
  max?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [open, setOpen] = useState(false);
  const date = value ? parseISO(value) : undefined;
  const disabled = [
    ...(min ? [{ before: parseISO(min) }] : []),
    ...(max ? [{ after: parseISO(max) }] : []),
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button id={id} type="button" variant="outline" aria-describedby={[id + "-value", describedBy].filter(Boolean).join(" ")} aria-invalid={invalid}
        className="h-11 w-full justify-start px-3 text-left font-normal aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20" />}>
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

const hours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
const minutes = Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, "0"));
const timeParts = [
  { label: "Timme", options: hours },
  { label: "Minut", options: minutes },
];

function TimePicker({ id, value, onChange, invalid, describedBy }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
  describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hour = "00", minute = "00"] = (value || "00:00").split(":");
  const parts = [hour, minute];
  const time = parts.join(":");

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button id={id} type="button" variant="outline"
      aria-label={value ? `Tid, ${time}` : "Välj tid"} aria-invalid={invalid} aria-describedby={describedBy}
      className="h-11 min-w-32 justify-start px-3 font-normal tabular-nums aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20" />}>
      <Clock aria-hidden="true" />
      {value ? time : "Välj tid"}
    </PopoverTrigger>
    <PopoverContent align="end" aria-label="Välj tid" className="w-64 max-w-[calc(100vw-2rem)] gap-3 border bg-card text-foreground">
      <div className="grid grid-cols-2 gap-2">
        {timeParts.map(({ label, options }, index) => {
          const partId = `${id}-${index}`;
          return <div key={label} className="grid gap-1.5">
            <Label htmlFor={partId}>{label}</Label>
            <NativeSelect id={partId} className="w-full tabular-nums" value={parts[index]}
              onChange={(event) => onChange(parts.map((part, i) => i === index ? event.target.value : part).join(":"))}>
              {options.map((option) => <NativeSelectOption key={option} value={option}>{option}</NativeSelectOption>)}
            </NativeSelect>
          </div>;
        })}
      </div>
      <Button type="button" className="self-end" onClick={() => setOpen(false)}>Klar</Button>
    </PopoverContent>
  </Popover>;
}

export function DateTimeField({ field, label }: { field: StringField; label: string }) {
  const id = useId();
  const [date, time] = field.state.value.split("T");
  const errors = field.state.meta.errors.flatMap((error) => typeof error === "string" ? [{ message: error }] : []);
  const invalid = errors.length > 0;

  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <Field data-invalid={invalid} className="gap-2">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <div className="min-w-0">
            <Label htmlFor={id + "-date"} className="sr-only">Datum</Label>
            <DatePicker id={id + "-date"} value={date} onChange={(value) => field.handleChange(`${value}T${time}`)} />
          </div>
          <TimePicker id={id + "-time"} value={time ?? ""} invalid={invalid} describedBy={invalid ? id + "-error" : undefined}
            onChange={(value) => field.handleChange(`${date}T${value}`)} />
        </div>
        <FieldError id={id + "-error"} errors={errors} />
      </Field>
    </fieldset>
  );
}
