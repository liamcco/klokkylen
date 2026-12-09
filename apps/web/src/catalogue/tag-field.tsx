import { useState } from "react";
import { Combobox } from "@base-ui/react/combobox";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { maxProductTagLength, maxProductTags, productTagKey } from "@klokkylen/contracts/catalogue";
import { Badge } from "~/shared/ui/badge";
import { Button } from "~/shared/ui/button";
import { Field, FieldDescription, FieldLabel } from "~/shared/ui/field";
import { Input } from "~/shared/ui/input";
import { productTagsQuery } from "./api";

export function TagField({ tags, onChange, disabled }: {
  tags: string[];
  onChange: (tags: string[]) => void;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState("");
  const catalogue = useQuery(productTagsQuery);
  const available = catalogue.data ?? [];
  const key = productTagKey(draft);
  const assigned = new Set(tags.map(productTagKey));
  const matches = available.filter((tag) => {
    const tagKey = productTagKey(tag);
    return tagKey.includes(key) && !assigned.has(tagKey);
  });
  const create = key && !assigned.has(key) && !available.some((tag) => productTagKey(tag) === key)
    ? draft.trim() : null;
  const atLimit = tags.length >= maxProductTags;

  return (
    <Field>
      <FieldLabel htmlFor="product-tags">Taggar</FieldLabel>
      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li key={tag} className="min-w-0 max-w-full">
              <Badge variant="secondary" className="h-auto max-w-full gap-1 whitespace-normal">
                <span className="min-w-0 wrap-anywhere">{tag}</span>
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`Ta bort taggen ${tag}`}
                  onClick={() => onChange(tags.filter((item) => item !== tag))}><X /></Button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <Combobox.Root
        items={create ? [...matches, create] : matches}
        filter={null}
        value={null}
        inputValue={draft}
        disabled={disabled || atLimit}
        autoHighlight
        onInputValueChange={(value, { reason }) => {
          if (reason !== "item-press") setDraft(value);
        }}
        onValueChange={(tag: string | null) => {
          if (tag === null) return;
          onChange([...tags, tag]);
          setDraft("");
        }}
      >
        <Combobox.Input render={<Input />} id="product-tags" maxLength={maxProductTagLength}
          placeholder="Sök efter eller skapa en tagg" aria-describedby="product-tags-hint" />
        <Combobox.Portal>
          <Combobox.Positioner sideOffset={4} className="z-20 w-(--anchor-width) max-w-(--available-width)">
            <Combobox.Popup className="rounded-lg border bg-card text-sm shadow-md">
              <Combobox.Empty className="px-3 py-2 text-muted-foreground empty:hidden">
                {catalogue.isPending ? "Läser in taggar…" : assigned.has(key) ? "Taggen har redan lagts till." : "Inga taggar tillgängliga."}
              </Combobox.Empty>
              <Combobox.List className="max-h-48 overflow-y-auto p-1 empty:hidden">
                {(tag: string) => (
                  <Combobox.Item key={tag} value={tag}
                    className="cursor-pointer rounded-md px-2 py-1.5 wrap-anywhere data-highlighted:bg-muted">
                    {tag === create ? `Skapa ”${tag}”` : tag}
                  </Combobox.Item>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
      <FieldDescription id="product-tags-hint">
        {atLimit ? `Högst ${maxProductTags} taggar per produkt.` : "Välj ett förslag eller skapa en tagg och spara sedan produkten."}
      </FieldDescription>
      {catalogue.isError && (
        <p role="status" className="text-sm text-muted-foreground">
          Det gick inte att läsa in taggförslag.{" "}
          <Button type="button" variant="link" className="h-auto p-0" onClick={() => void catalogue.refetch()}>Försök igen</Button>
        </p>
      )}
    </Field>
  );
}
