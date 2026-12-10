import { Combobox } from "@base-ui/react/combobox";
import { useQuery } from "@tanstack/react-query";
import { LoaderCircle, Search, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { productTagKey } from "@klokkylen/contracts/catalogue";
import { recordKindLabels, recordKinds, type RecordKind } from "@klokkylen/contracts/ledger";
import { productTagsQuery, productsQuery } from "~/catalogue/api";
import { Badge } from "~/shared/ui/badge";
import { Button } from "~/shared/ui/button";
import { Input } from "~/shared/ui/input";
import { recordActorsQuery } from "./api";
import type { RecordLogFilters } from "./search";

const searchLimit = 100;
const statusLabels = { saved: "Sparad", void: "Makulerad" } as const;

const filterLabels = { by: "Person", action: "Händelse", product: "Produkt", tag: "Tagg", liquor: "Typ", status: "Status" };
type Filter = keyof typeof filterLabels;
type Option = { value: string; label: string };

function readDraft(draft: string) {
  const match = /(?:^|\s)(by|action|product|tag|liquor|liqour|status):([\s\S]*)$/i.exec(draft);
  const prefix = match?.[1]?.toLowerCase();
  return match ? {
    q: draft.slice(0, match.index).trim().slice(0, searchLimit) || undefined,
    filter: (prefix === "liqour" ? "liquor" : prefix) as Filter,
    term: match[2]!.trim().toLocaleLowerCase("sv-SE"),
  } : { q: draft.trim().slice(0, searchLimit) || undefined };
}

export function RecordSearchBox({ search, onChange, searching }: {
  search: RecordLogFilters;
  onChange: (patch: Partial<RecordLogFilters>) => void;
  searching: boolean;
}) {
  const [draft, setDraft] = useState(search.q ?? "");
  const [open, setOpen] = useState(false);
  const submittedQuery = useRef(search.q);
  const input = useRef<HTMLInputElement>(null);
  const { q, filter, term } = readDraft(draft);
  const selected: Record<Filter, string[]> = {
    by: search.by ?? [],
    action: search.kinds ?? [],
    product: search.products ?? [],
    tag: search.tags ?? [],
    liquor: search.liquor ? ["liquor"] : [],
    status: search.status ? [search.status] : [],
  };
  const actors = useQuery({ ...recordActorsQuery, enabled: filter === "by" || selected.by.length > 0 });
  const catalogue = useQuery({ ...productsQuery, enabled: filter === "product" || selected.product.length > 0 });
  const tags = useQuery({ ...productTagsQuery, enabled: filter === "tag" || selected.tag.length > 0 });
  const options: Record<Filter, Option[]> = {
    by: actors.data ?? [],
    action: recordKinds.map((value) => ({ value, label: recordKindLabels[value] })),
    product: catalogue.data?.products.map(({ id, name }) => ({ value: id, label: name })) ?? [],
    tag: tags.data?.map((label) => ({ value: productTagKey(label), label })) ?? [],
    liquor: [{ value: "liquor", label: "Sprit" }],
    status: [{ value: "saved", label: statusLabels.saved }, { value: "void", label: statusLabels.void }],
  };
  const matches = filter ? options[filter].filter(({ value, label }) =>
    !selected[filter].includes(value) &&
    (label.toLocaleLowerCase("sv-SE").includes(term!) ||
      ((filter === "action" || filter === "liquor" || filter === "status") && value.includes(term!)) ||
      (filter === "liquor" && "liqour".includes(term!)))) : [];
  const suggestions = filter === "by" ? actors : filter === "product" ? catalogue : filter === "tag" ? tags : undefined;

  useEffect(() => {
    if (search.q !== submittedQuery.current) {
      submittedQuery.current = search.q;
      setDraft(search.q ?? "");
      setOpen(false);
    }
  }, [search.q]);

  const submitText = useEffectEvent(() => {
    submittedQuery.current = q;
    onChange({ q });
  });
  useEffect(() => {
    if (q === search.q) return;
    const timer = window.setTimeout(() => submitText(), 300);
    return () => window.clearTimeout(timer);
  }, [q, search.q]);

  function changeSelection(filter: Filter, values: string[], text: Partial<RecordLogFilters> = {}) {
    const selection = values.length ? values : undefined;
    if (filter === "by") onChange({ ...text, by: selection });
    if (filter === "action") onChange({ ...text, kinds: selection as RecordKind[] | undefined });
    if (filter === "product") onChange({ ...text, products: selection });
    if (filter === "tag") onChange({ ...text, tags: selection });
    if (filter === "liquor") onChange({ ...text, liquor: selection ? true : undefined });
    if (filter === "status") onChange({ ...text, status: selection?.at(-1) as RecordLogFilters["status"] });
  }

  function select(option: Option | null) {
    if (!filter || !option) return;
    submittedQuery.current = q;
    setDraft(q ?? "");
    setOpen(false);
    changeSelection(filter, [...selected[filter], option.value], { q });
  }

  function chipLabel(filter: Filter, value: string) {
    if (filter === "action") return recordKindLabels[value as RecordKind];
    if (filter === "status") return statusLabels[value as keyof typeof statusLabels];
    if (filter === "tag") return options.tag.find((option) => option.value === value)?.label ?? value;
    return options[filter].find((option) => option.value === value)?.label ??
      (filter === "product" ? "Vald produkt" : value.startsWith("name:") ? value.slice(5) : "Vald person");
  }

  return <div role="search" aria-label="Sök händelser" className="min-w-0">
    <Combobox.Root items={matches} filter={null} value={null} inputValue={draft} autoHighlight
      open={open && Boolean(filter)}
      itemToStringLabel={(option: Option) => option.label}
      onOpenChange={setOpen}
      onInputValueChange={(value, { reason }) => {
        if (reason === "input-change") {
          setDraft(value);
          setOpen(true);
        }
      }}
      onValueChange={select}>
      <div className="relative">
        {searching
          ? <LoaderCircle aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-primary motion-safe:animate-spin" />
          : <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />}
        <Combobox.Input render={<Input ref={input} className="h-11 border-border bg-card pl-9" />}
          aria-label="Sök händelser" aria-describedby="record-search-hint"
          placeholder="Sök produkt, person eller händelse"
          maxLength={filter ? undefined : searchLimit}
          onFocus={() => setOpen(true)} />
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} className="z-30 w-(--anchor-width) max-w-(--available-width)">
          <Combobox.Popup className="rounded-lg border bg-card text-sm shadow-md">
            <Combobox.Empty className="px-3 py-2 text-muted-foreground">
              {suggestions?.isPending ? "Läser in förslag…" : suggestions?.isError ? "Det gick inte att läsa in förslag." : "Inga matchande förslag."}
            </Combobox.Empty>
            <Combobox.List className="max-h-[min(16rem,var(--available-height))] overflow-y-auto overscroll-contain p-1 empty:hidden">
              {(option: Option) => <Combobox.Item key={option.value} value={option}
                className="min-h-10 cursor-pointer rounded-md px-2.5 py-2 wrap-anywhere data-highlighted:bg-muted">
                {option.label}
              </Combobox.Item>}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
    <p id="record-search-hint" className="mt-1.5 text-xs text-muted-foreground">
      <code>by:</code> | <code>action:</code> | <code>product:</code> | <code>tag:</code> | <code>liquor:</code> | <code>status:</code>
    </p>
    {Object.values(selected).some((values) => values.length > 0) && <ul aria-label="Aktiva sökfilter" className="mt-2 flex flex-wrap gap-1.5">
      {(Object.keys(selected) as Filter[]).flatMap((filter) => selected[filter].map((value) => {
        const label = chipLabel(filter, value);
        return <li key={`${filter}-${value}`} className="min-w-0 max-w-full">
          <Badge variant="secondary" className="h-auto min-h-8 max-w-full gap-1.5 pr-0.5 whitespace-normal">
            <span className="min-w-0 wrap-anywhere"><span className="text-muted-foreground">{filterLabels[filter]}</span> {label}</span>
            <Button type="button" variant="ghost" size="icon-sm" className="shrink-0"
              aria-label={`Ta bort filter ${filterLabels[filter]} ${label}`}
              onClick={() => {
                input.current?.focus();
                changeSelection(filter, selected[filter].filter((item) => item !== value));
              }}><X aria-hidden="true" /></Button>
          </Badge>
        </li>;
      }))}
    </ul>}
  </div>;
}
