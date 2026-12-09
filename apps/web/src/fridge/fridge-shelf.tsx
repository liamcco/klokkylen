import { useId, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "~/shared/ui/button";

export function FridgeShelf<Item extends { id: string }>({ name, items, perPage, emptyMessage, renderItem }: {
  name: string;
  items: Item[];
  perPage: number;
  emptyMessage: string;
  renderItem: (item: Item, pageIndex: number) => ReactNode;
}) {
  const headingId = useId();
  const [page, setPage] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const pageCount = Math.ceil(items.length / perPage);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));

  function move(direction: number) {
    const element = track.current;
    if (!element) return;
    element.scrollTo({ left: (currentPage + direction) * element.clientWidth });
  }

  return (
    <section className="fridge-shelf" aria-labelledby={headingId}>
      <div className="flex min-h-8 items-center justify-between gap-2 px-1">
        <h2 id={headingId} className="text-sm font-semibold">{name}</h2>
        {pageCount > 1 && (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label={`Föregående på ${name}`} disabled={currentPage <= 0}
              onClick={() => move(-1)}><ChevronLeft /></Button>
            <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">{currentPage + 1} / {pageCount}</span>
            <Button variant="ghost" size="icon-sm" aria-label={`Fler på ${name}`} disabled={currentPage >= pageCount - 1}
              onClick={() => move(1)}><ChevronRight /></Button>
          </div>
        )}
      </div>
      {pageCount ? (
        <div
          ref={track}
          className="fridge-track"
          onScroll={({ currentTarget }) => setPage(Math.round(currentTarget.scrollLeft / currentTarget.clientWidth))}
        >
          {Array.from({ length: pageCount }, (_, index) => (
            <ul className="fridge-page" key={index}>
              {items.slice(index * perPage, (index + 1) * perPage).map((item) => (
                <li key={item.id} className="fridge-slot">{renderItem(item, index)}</li>
              ))}
            </ul>
          ))}
        </div>
      ) : <div className="fridge-empty">{emptyMessage}</div>}
    </section>
  );
}
