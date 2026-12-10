import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { formatPrice } from "~/catalogue/format";
import { bottleLabel, formatCentilitres } from "~/liquor/format";
import { Badge } from "~/shared/ui/badge";
import { cn } from "~/shared/utils";

/** Shared building blocks for the detail view of every kind of record in Händelser. */

const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });
const dateOnly = new Intl.DateTimeFormat("sv-SE", { dateStyle: "long", timeZone: "Europe/Oslo" });

export function Time({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}

export function Day({ value }: { value: string }) {
  return <time dateTime={value}>{dateOnly.format(new Date(value))}</time>;
}

export function signed(value: number) {
  return value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : "0";
}

/** The red banner a voided record shows first: when, by whom and why. */
export function VoidedNotice({ at, by, reason }: { at: string | null; by: string | null; reason: string | null }) {
  return <div role="status" className="grid gap-1 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
    <p className="font-semibold text-destructive">
      Makulerad{at && <> <Time value={at} /></>}{by && <span className="font-normal"> av {by}</span>}
    </p>
    {reason && <p className="whitespace-pre-wrap wrap-anywhere">Anledning: {reason}</p>}
  </div>;
}

export type Fact = { label: string; value: ReactNode; wide?: boolean };

/** Label and value tiles: two to a row on a phone, so the basics fit above the fold. */
export function Facts({ items }: { items: (Fact | false | null | undefined | "")[] }) {
  const facts = items.filter((item): item is Fact => Boolean(item));
  return <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border text-sm">
    {facts.map(({ label, value, wide }) => <div key={label} className={cn("min-w-0 bg-card px-3 py-2.5", wide && "col-span-2")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium wrap-anywhere">{value}</dd>
    </div>)}
  </dl>;
}

export function Chips({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1.5">{children}</div>;
}

export function Chip({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "warning" }) {
  return <Badge variant={tone === "warning" ? "destructive" : "secondary"} className="h-6 px-2.5">{children}</Badge>;
}

export function SectionHeading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return <div className="flex items-baseline justify-between gap-3">
    <h3 className="text-sm font-semibold">{children}</h3>
    {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
  </div>;
}

/** A framed list. Rows carry their own padding so dividers run edge to edge. */
export function Rows({ children, voided }: { children: ReactNode; voided?: boolean }) {
  return <ul className={cn("divide-y overflow-hidden rounded-xl border bg-card", voided && "opacity-60 [&_strong]:line-through")}>{children}</ul>;
}

export function Row({ children }: { children: ReactNode }) {
  return <li className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 px-3 py-3 text-sm">{children}</li>;
}

/** A signed change, coloured by direction. */
export function Delta({ children, direction, className }: { children: ReactNode; direction: number; className?: string }) {
  return <span className={cn("rounded-md px-1.5 py-0.5 text-sm font-semibold tabular-nums",
    direction > 0 && "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
    direction < 0 && "bg-destructive/10 text-destructive",
    direction === 0 && "bg-muted text-muted-foreground", className)}>{children}</span>;
}

export type MovementView = {
  productId: string; productName: string; bottleId: string | null;
  quantity: number; balanceBefore: number; balanceAfter: number; averageCostAfterMinor?: number;
};

/**
 * What a record did to the stock, one card per drink. Liquor moves in ml per bottle and is shown in cl,
 * several bottles of one drink sharing a card.
 */
export function MovementList({ movements, voided }: { movements: MovementView[]; voided?: boolean }) {
  const groups = new Map<string, MovementView[]>();
  for (const movement of movements) groups.set(movement.productId, [...groups.get(movement.productId) ?? [], movement]);
  return <Rows voided={voided}>
    {[...groups.values()].map((group) => {
      const [first] = group;
      const liquor = first!.bottleId !== null;
      const total = group.reduce((sum, movement) => sum + movement.quantity, 0);
      const fmt = (value: number) => liquor ? formatCentilitres(value) : String(value);
      const delta = liquor ? `${total > 0 ? "+" : total < 0 ? "−" : ""}${formatCentilitres(Math.abs(total))}` : signed(total);
      return <li key={first!.productId} className="grid gap-1.5 px-3 py-3 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <strong className="min-w-0 wrap-anywhere">{first!.productName}</strong>
          <Delta direction={total}>{delta}</Delta>
        </div>
        {group.length === 1 && !liquor && <Balance movement={group[0]!} format={fmt} />}
        {(liquor || group.length > 1) && <ul className="grid gap-1 text-muted-foreground">
          {group.map((movement, index) => <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span>{movement.bottleId ? bottleLabel(movement.bottleId) : "Saldo"}</span>
            <Balance movement={movement} format={fmt} />
          </li>)}
        </ul>}
        {first!.averageCostAfterMinor !== undefined && group.length === 1 && <p className="text-xs text-muted-foreground tabular-nums">
          Genomsnittligt inköpspris i lager efter detta: {formatPrice(liquor ? first!.averageCostAfterMinor * 10 : first!.averageCostAfterMinor)}{liquor ? " per cl" : " per styck"}
        </p>}
      </li>;
    })}
  </Rows>;
}

function Balance({ movement, format }: { movement: MovementView; format: (value: number) => string }) {
  return <p className="flex flex-wrap items-baseline gap-x-2 text-muted-foreground tabular-nums">
    <span>Saldo {format(movement.balanceBefore)} → <span className="font-medium text-foreground">{format(movement.balanceAfter)}</span></span>
    {movement.balanceAfter < 0 && <Chip tone="warning">Negativt saldo</Chip>}
  </p>;
}

/** The stock movements behind a record, collapsed because they restate what the lines above already say. */
export function MovementsDisclosure({ count, children }: { count: number; children: ReactNode }) {
  return <details className="group grid gap-2">
    <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 rounded-lg text-sm font-semibold [&::-webkit-details-marker]:hidden">
      <ChevronDown aria-hidden="true" className="size-4 text-primary transition-transform group-open:rotate-180" />
      Lagerrörelser <span className="font-normal text-muted-foreground">({count})</span>
    </summary>
    <div className="pt-1">{children}</div>
  </details>;
}
