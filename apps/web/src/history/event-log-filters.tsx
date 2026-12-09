import { CalendarDays, ChevronDown, Search } from "lucide-react";
import { useEffect, useState } from "react";
import {
  historyEventKinds, historyEventLabels, historyEventSearchLimit, historyRangeLabels, historyRanges,
  liquorHistoryEventKinds, readHistoryEventKind, readHistoryRange, type HistoryEventFilters, type HistoryRange,
} from "@klokkylen/contracts/history";
import { formatDate } from "~/catalogue/format";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { DatePicker } from "~/shared/ui/date-picker";
import { Label } from "~/shared/ui/label";
import { NativeSelect, NativeSelectOption } from "~/shared/ui/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "~/shared/ui/popover";
import type { EventLogSearch } from "./api";

type DateFilter = Pick<HistoryEventFilters, "from" | "through"> & { range: HistoryRange };

export function EventLogFilters({ search, onChange }: { search: EventLogSearch; onChange: (patch: Partial<EventLogSearch>) => void }) {
  const kinds = search.scope === "liquor" ? liquorHistoryEventKinds : historyEventKinds;
  const [query, setQuery] = useState(search.q ?? "");
  useEffect(() => setQuery(search.q ?? ""), [search.q]);

  return <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
    <form role="search" aria-label="Sök händelser" className="flex min-w-0 gap-2" onSubmit={(event) => {
      event.preventDefault();
      const q = query.trim();
      setQuery(q);
      onChange({ q: q || undefined });
    }}>
      <div className="relative min-w-0 flex-1">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" name="q" aria-label="Sök efter produkt, person eller händelsetyp"
          placeholder="Sök produkt, person eller händelsetyp" value={query} onChange={(event) => setQuery(event.target.value)}
          maxLength={historyEventSearchLimit}
          className="h-11 border-border bg-card pl-9" />
      </div>
      <Button type="submit" className="h-11">Sök</Button>
    </form>
    <NativeSelect aria-label="Händelsetyp" value={search.kind ?? ""} className="w-full sm:w-48 [&_select]:h-11 [&_select]:border-border [&_select]:bg-card"
      onChange={(event) => onChange({ kind: readHistoryEventKind(event.target.value) })}>
      <NativeSelectOption value="">Alla händelsetyper</NativeSelectOption>
      {kinds.map((kind) => <NativeSelectOption key={kind} value={kind}>{historyEventLabels[kind]}</NativeSelectOption>)}
    </NativeSelect>
    <EventDates filter={search} onChange={(dates) => onChange({ ...dates, at: undefined })} />
  </div>;
}

function dateLabel({ from, through, range }: DateFilter) {
  if (from && through) return from === through ? formatDate(from) : `${formatDate(from)} – ${formatDate(through)}`;
  if (from) return `Från ${formatDate(from)}`;
  if (through) return `Till ${formatDate(through)}`;
  return range === "all" ? "Alla datum" : `Senaste ${historyRangeLabels[range]}`;
}

function EventDates({ filter: { range, from, through }, onChange }: { filter: DateFilter; onChange: (value: DateFilter) => void }) {
  const filter = { range, from, through };
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateFilter>(filter);

  return <Popover open={open} onOpenChange={(next) => {
    if (next) setDraft(filter);
    setOpen(next);
  }}>
    <PopoverTrigger render={<Button type="button" variant="outline" className="h-11 justify-between bg-card px-3"
      aria-label={`Filtrera efter datum (${dateLabel(filter)})`} />}>
      <CalendarDays aria-hidden="true" className="text-primary" />
      <span className="flex-1 text-left">{dateLabel(filter)}</span>
      <ChevronDown aria-hidden="true" className="text-muted-foreground" />
    </PopoverTrigger>
    <PopoverContent align="end" aria-label="Filtrera efter datum" className="w-72 max-w-[calc(100vw-2rem)] border bg-card text-foreground">
      <form className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3" onSubmit={(event) => {
        event.preventDefault();
        setOpen(false);
        onChange(draft);
      }}>
        <Label className="grid min-w-0 gap-1.5">
          Period
          <NativeSelect value={draft.range} className="w-full" onChange={(event) => {
            setDraft({ range: readHistoryRange(event.target.value) ?? "all" });
          }}>
            {historyRanges.map((range) => <NativeSelectOption key={range} value={range}>
              {range === "all" ? "Alla datum" : `Senaste ${historyRangeLabels[range]}`}
            </NativeSelectOption>)}
          </NativeSelect>
        </Label>
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="event-log-from">Från datum</Label>
          <DatePicker id="event-log-from" value={draft.from} placeholder="Välj datum" max={draft.through}
            onChange={(from) => setDraft({ ...draft, range: "all", from })} />
        </div>
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="event-log-through">Till datum</Label>
          <DatePicker id="event-log-through" value={draft.through} placeholder="Välj datum" min={draft.from}
            onChange={(through) => setDraft({ ...draft, range: "all", through })} />
        </div>
        <div className="flex justify-between gap-2">
          <Button type="button" variant="ghost" onClick={() => {
            setOpen(false);
            onChange({ range: "all", from: undefined, through: undefined });
          }}>Rensa datum</Button>
          <Button type="submit">Visa händelser</Button>
        </div>
      </form>
    </PopoverContent>
  </Popover>;
}
