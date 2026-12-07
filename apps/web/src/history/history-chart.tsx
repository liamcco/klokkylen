import { defineChart, dot, lineY, ruleX } from "@tanstack/charts";
import { d3Curve } from "@tanstack/charts/d3/shape";
import { decorative } from "@tanstack/charts/mark/decorative";
import { Chart } from "@tanstack/charts/react";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { scaleUtc } from "@tanstack/charts/scales/time";
import { tooltip } from "@tanstack/charts/tooltip";
import { curveStepAfter } from "d3-shape";
import { useId, useMemo } from "react";
import type { HistoryPoint, InventoryHistory } from "../../../../shared/history";
import type { InventoryFigures, InventoryView } from "../../../../shared/valuation";
import { formatPrice } from "../catalogue/format";

const oslo = "Europe/Oslo";
const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: oslo });
const month = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric", timeZone: oslo });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: oslo });
const count = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const stepAfter = d3Curve(curveStepAfter);
const primary = "var(--primary)";
const secondary = "#466b36";
const unknown = "#925316";

const charts = {
  value: {
    title: "Lagervärde",
    unit: "SEK",
    series: [
      { key: "purchaseValueMinor", label: "Inköpsvärde", color: primary, dashed: false },
      { key: "sellingValueMinor", label: "Försäljningsvärde", color: secondary, dashed: true },
    ],
    format: formatPrice,
  },
  purchase: {
    title: "Historiska inköpspriser",
    unit: "SEK",
    series: [{ key: "averagePurchasePriceMinor", label: "Genomsnittligt inköpspris", color: primary, dashed: false }],
    format: formatPrice,
  },
  stock: {
    title: "Lagermängd",
    unit: "Enheter",
    series: [
      { key: "stockSize", label: "I lager", color: primary, dashed: false },
    ],
    format: count.format,
  },
} satisfies Record<string, {
  title: string;
  unit: string;
  series: { key: keyof InventoryFigures; label: string; color: string; dashed?: boolean }[];
  format: (value: number) => string;
}>;

export function HistoryChart({ kind, view, history, selected, onSelect }: {
  kind: keyof typeof charts;
  view: InventoryView;
  history: InventoryHistory;
  selected: HistoryPoint | undefined;
  onSelect: (point: HistoryPoint) => void;
}) {
  const heading = useId();
  const { title, unit, series, format } = charts[kind];
  const displayedUnit = view === "liquor" ? {
    value: unit, stock: "Motsvarande 4 cl-snaps med 40 % alkohol", purchase: "SEK per motsvarande snaps",
  }[kind] : kind === "purchase" ? "SEK per burk" : unit;
  const items = view === "cans" ? "cans" : "bottles";
  const definition = useMemo(() => {
    const points = history.points;
    const x = (point: HistoryPoint) => new Date(point.at);
    const start = new Date(history.from);
    const end = new Date(history.through);
    const spansMonths = end.valueOf() - start.valueOf() > 120 * 86_400_000;
    const max = points.reduce((highest, point) => Math.max(highest, ...series.map(({ key }) => point.inventory[view][key] ?? 0)), 1);

    const lines = series.map(({ key, color, dashed }) => decorative(lineY(points, {
      id: key, x, y: (point) => point.inventory[view][key], key: "at", curve: stepAfter,
      stroke: color, strokeDasharray: dashed ? "5 4" : undefined,
    })));
    const changes = series.map(({ key, color }) => dot(points.filter((point, index) => {
      const previous = points[index - 1];
      if (!point.hasEvent || point.inventory[view][key] === null) return false;
      if (!previous || previous.inventory[view][key] !== point.inventory[view][key]) return true;
      return key === "purchaseValueMinor" && point.inventory[view].unknownCost !== previous.inventory[view].unknownCost;
    }), {
      id: `${key}-change`, x, y: (point) => point.inventory[view][key], key: "at", fill: color, r: 3.5,
    }));

    return defineChart({
      marks: [
        ...lines,
        ...(selected ? [decorative(ruleX([new Date(selected.at)], {
          stroke: "var(--muted-foreground)", strokeDasharray: "3 3",
        }))] : []),
        ...changes,
        ...(kind === "value" ? [decorative(dot(points.filter((point, index) => point.inventory[view].unknownCost > 0 &&
          point.inventory[view].unknownCost !== points[index - 1]?.inventory[view].unknownCost
        ), {
          id: "unknown-cost", x, y: (point) => point.inventory[view].purchaseValueMinor, key: "at", r: 5.5,
          fill: "none", stroke: unknown, strokeWidth: 2,
        }))] : []),
      ],
      scales: {
        x: {
          scale: scaleUtc().domain([start.valueOf() === end.valueOf() ? new Date(end.valueOf() - 86_400_000) : start, end]),
          axis: { ticks: { count: 3, format: (value) => (spansMonths ? month : day).format(value) } },
        },
        y: {
          scale: scaleLinear().domain([0, max]),
          nice: true,
          grid: true,
          axis: { ticks: { count: 4, format: (value) => {
            if (kind === "stock" && view === "cans" && !Number.isInteger(value)) return "";
            return compact.format(kind === "stock" ? value : value / 100);
          } } },
        },
      },
      theme: {
        background: "transparent", foreground: "var(--foreground)",
        muted: "var(--muted-foreground)", grid: "var(--border)",
      },
      tooltip: {
        use: tooltip,
        content: ([focused]) => {
          if (!focused) return { rows: [] };
          const point = focused.datum;
          const figures = point.inventory[view];
          const rows = series.map(({ key, label, color }) => {
            const value = figures[key];
            return { label, color, value: value === null ? "Ej tillgängligt" : format(value) };
          });
          if (kind === "value" && figures.unknownCost > 0) {
            rows.push({
              label: `Unknown purchase cost (${items})`, color: unknown,
              value: count.format(figures.unknownCost),
            });
          }
          if (kind === "value" && figures.missingSellingPrice > 0) {
            rows.push({
              label: `Missing selling price (${items})`, color: unknown,
              value: count.format(figures.missingSellingPrice),
            });
          }
          if (view === "liquor" && kind !== "purchase" && figures.unknownMeasurements > 0) {
            rows.push({
              label: "Volym eller alkoholhalt saknas (flaskor)", color: unknown,
              value: count.format(figures.unknownMeasurements),
            });
          }
          return { title: dateTime.format(new Date(point.at)), rows };
        },
      },
    });
  }, [history, kind, view, selected, series, format, items]);

  const displayed = (selected ?? history.points.at(-1))?.inventory[view];
  return <section aria-labelledby={heading} className="min-w-0 rounded-xl border bg-card p-3 sm:p-4">
    <h3 id={heading} className="font-semibold">{title} <span className="text-sm font-normal text-muted-foreground">({displayedUnit})</span></h3>
    <ul aria-label={selected ? "Värden vid vald händelse" : "Senaste värden"} className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {series.map(({ key, label, color, dashed }) => <li key={key} className="flex items-center gap-2">
        <span aria-hidden="true" className="w-4 border-t-2" style={{ borderColor: color, borderTopStyle: dashed ? "dashed" : "solid" }} />
        {label}{displayed && <strong className="tabular-nums">{displayed[key] === null ? "Ej tillgängligt" : format(displayed[key])}</strong>}
      </li>)}
    </ul>
    {kind === "value" && history.points.some((point) => point.inventory[view].unknownCost > 0) && <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
      <span aria-hidden="true" className="ml-1 size-2 rounded-full border-2" style={{ borderColor: unknown }} />
      {displayed && displayed.unknownCost > 0
        ? `Unknown purchase cost (${items}) ${count.format(displayed.unknownCost)}`
        : "Cirklar markerar okända inköpsvärden"}
    </p>}
    {kind === "purchase" && <p className="mt-1 text-sm text-muted-foreground">Viktat efter lagersaldo med känt inköpspris.</p>}
    {kind === "stock" && view === "liquor" && <p className="mt-1 text-sm text-muted-foreground">
      Öppnade flaskor räknas med full volym tills de markeras som tömda.
      {displayed && displayed.unknownMeasurements > 0 && ` Missing volume or ABV (bottles) ${count.format(displayed.unknownMeasurements)}.`}
    </p>}
    <Chart definition={definition} height={200} ariaLabel={title}
      ariaDescription="Använd piltangenterna för att gå mellan ändringar. Tryck på Retur för att välja en tidpunkt och visa dess händelser."
      onSelect={(point) => { if (point) onSelect(point.datum); }}
      className="mt-2 [&_svg:focus-visible]:outline-2 [&_svg:focus-visible]:outline-ring" />
  </section>;
}
