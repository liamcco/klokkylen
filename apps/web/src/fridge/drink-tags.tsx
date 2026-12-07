import { Badge } from "~/shared/ui/badge";

export function DrinkTags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;

  return (
    <ul aria-label="Taggar" className="mt-1 flex flex-wrap gap-1">
      {tags.map((tag) => (
        <li key={tag} className="min-w-0 max-w-full">
          <Badge variant="secondary" className="h-auto max-w-full whitespace-normal wrap-anywhere">{tag}</Badge>
        </li>
      ))}
    </ul>
  );
}
