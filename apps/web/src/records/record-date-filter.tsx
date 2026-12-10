import { useForm, useStore } from "@tanstack/react-form";
import { CalendarDays, ChevronDown } from "lucide-react";
import { useState } from "react";
import { historyRangeLabels, historyRanges, readHistoryRange, type HistoryRange } from "@klokkylen/contracts/history";
import { formatDate } from "~/catalogue/format";
import { Button } from "~/shared/ui/button";
import { DatePicker } from "~/shared/ui/date-picker";
import { Form } from "~/shared/ui/form";
import { FormField } from "~/shared/ui/form-field";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "~/shared/ui/popover";
import { RecordSearchBox } from "./record-search-box";
import type { RecordLogFilters } from "./search";

type DateFilter = { from?: string; through?: string; range: HistoryRange };

export function RecordFilters({ search, onChange, searching }: {
  search: RecordLogFilters;
  onChange: (patch: Partial<RecordLogFilters>) => void;
  searching: boolean;
}) {
  return <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
    <RecordSearchBox search={search} onChange={onChange} searching={searching} />
    <RecordDates filter={{ range: search.range ?? "all", from: search.from, through: search.through }}
      onChange={(dates) => onChange({ ...dates, range: dates.range === "all" ? undefined : dates.range })} />
  </div>;
}

function dateLabel({ from, through, range }: DateFilter) {
  if (from && through) return from === through ? formatDate(from) : `${formatDate(from)} – ${formatDate(through)}`;
  if (from) return `Från ${formatDate(from)}`;
  if (through) return `Till ${formatDate(through)}`;
  return range === "all" ? "Alla datum" : `Senaste ${historyRangeLabels[range]}`;
}

function RecordDates({ filter: { range, from, through }, onChange }: { filter: DateFilter; onChange: (value: DateFilter) => void }) {
  const filter = { range, from, through };
  const [open, setOpen] = useState(false);
  const form = useForm({
    defaultValues: { range, from: from ?? "", through: through ?? "" },
    onSubmit: ({ value }) => {
      setOpen(false);
      onChange({ range: value.range, from: value.from || undefined, through: value.through || undefined });
    },
  });
  const dates = useStore(form.store, (state) => state.values);

  return <Popover open={open} onOpenChange={(next) => {
    if (next) form.reset({ range, from: from ?? "", through: through ?? "" });
    setOpen(next);
  }}>
    <PopoverTrigger render={<Button type="button" variant="outline" className="h-11 justify-between bg-card px-3"
      aria-label={`Filtrera efter datum (${dateLabel(filter)})`} />}>
      <CalendarDays aria-hidden="true" className="text-primary" />
      <span className="flex-1 text-left">{dateLabel(filter)}</span>
      <ChevronDown aria-hidden="true" className="text-muted-foreground" />
    </PopoverTrigger>
    <PopoverContent align="end" aria-label="Filtrera efter datum" className="w-72 max-w-[calc(100vw-2rem)] border bg-card text-foreground">
      <Form className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3" submit={() => form.handleSubmit()}>
        <form.Field name="range">
          {(field) => <FormField field={field} label="Period" className="min-w-0 gap-1.5">
            {(control) => <NativeSelect {...control} value={field.state.value} className="w-full" onChange={(event) => {
              field.handleChange(readHistoryRange(event.target.value) ?? "all");
              form.setFieldValue("from", "");
              form.setFieldValue("through", "");
            }}>
              {historyRanges.map((range) => <NativeSelectOption key={range} value={range}>
                {range === "all" ? "Alla datum" : `Senaste ${historyRangeLabels[range]}`}
              </NativeSelectOption>)}
            </NativeSelect>}
          </FormField>}
        </form.Field>
        <form.Field name="from">
          {(field) => <FormField field={field} label="Från datum" className="min-w-0 gap-1.5">
            {(control) => <DatePicker {...control} value={field.state.value} placeholder="Välj datum" max={dates.through}
              onChange={(from) => {
                field.handleChange(from);
                form.setFieldValue("range", "all");
              }} />}
          </FormField>}
        </form.Field>
        <form.Field name="through">
          {(field) => <FormField field={field} label="Till datum" className="min-w-0 gap-1.5">
            {(control) => <DatePicker {...control} value={field.state.value} placeholder="Välj datum" min={dates.from}
              onChange={(through) => {
                field.handleChange(through);
                form.setFieldValue("range", "all");
              }} />}
          </FormField>}
        </form.Field>
        <div className="flex justify-between gap-2">
          <Button type="button" variant="ghost" onClick={() => {
            setOpen(false);
            onChange({ range: "all", from: undefined, through: undefined });
          }}>Rensa datum</Button>
          <Button type="submit">Visa händelser</Button>
        </div>
      </Form>
    </PopoverContent>
  </Popover>;
}
