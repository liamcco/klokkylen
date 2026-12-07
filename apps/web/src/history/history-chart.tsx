import { defineChart, dot, lineY, ruleX } from "@tanstack/charts";
import { d3Curve } from "@tanstack/charts/d3/shape";
import { decorative } from "@tanstack/charts/mark/decorative";
import { Chart } from "@tanstack/charts/react";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { scaleUtc } from "@tanstack/charts/scales/time";
import { tooltip } from "@tanstack/charts/tooltip";
import { curveStepAfter } from "d3-shape";
import { useId, useMemo } from "react";
import type { HistoryPoint, HistoryTotals, InventoryHistory } from "../../../../shared/history";
import { formatPrice } from "../catalogue/format";

const oslo = "Europe/Oslo";
const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: oslo });
const month = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric", timeZone: oslo });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: oslo });
const count = new Intl.NumberFormat();
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const stepAfter = d3Curve(curveStepAfter);
const primary = "var(--primary)";
const secondary = "#466b36";
const unknown = "#925316";

const charts = {
  value: {
    title: "Inventory value",
    unit: "SEK",
    series: [
      { key: "knownPurchaseValueMinor", label: "Purchase cost (known subtotal)", color: primary },
      { key: "sellingValueMinor", label: "Selling price", color: secondary, dashed: true },
    ],
    format: formatPrice,
  },
  stock: {
    title: "Stock size",
    unit: "Units",
    series: [
      { key: "sellableUnits", label: "Sellable cans and bottles", color: primary },
      { key: "presentLiquorBottles", label: "Present liquor bottles", color: secondary, dashed: true },
    ],
    format: count.format,
  },
} satisfies Record<string, {
  title: string;
  unit: string;
  series: { key: keyof HistoryTotals; label: string; color: string; dashed?: boolean }[];
  format: (value: number) => string;
}>;

function unknownCostLabel(point: HistoryPoint) {
  const { unknownCostUnits: units, unknownCostBottles: bottles } = point;
  return `${count.format(units)} ${units === 1 ? "unit" : "units"} and ${count.format(bottles)} liquor ${bottles === 1 ? "bottle" : "bottles"}`;
}

function hasUnknownCost(point: HistoryPoint) {
  return point.unknownCostUnits > 0 || point.unknownCostBottles > 0;
}

export function HistoryChart({ kind, history, selected, onSelect }: {
  kind: keyof typeof charts;
  history: InventoryHistory;
  selected: HistoryPoint | undefined;
  onSelect: (point: HistoryPoint) => void;
}) {
  const heading = useId();
  const { title, unit, series, format } = charts[kind];
  const definition = useMemo(() => {
    const points = history.points;
    const x = (point: HistoryPoint) => new Date(point.at);
    const start = new Date(history.from);
    const end = new Date(history.through);
    const spansMonths = end.valueOf() - start.valueOf() > 120 * 86_400_000;
    const max = points.reduce((highest, point) => Math.max(highest, ...series.map(({ key }) => point[key])), 1);

    const lines = series.map(({ key, color, dashed }) => decorative(lineY(points, {
      id: key, x, y: key, key: "at", curve: stepAfter,
      stroke: color, strokeDasharray: dashed ? "5 4" : undefined,
    })));
    const changes = series.map(({ key, color }) => dot(points.filter((point, index) => {
      const previous = points[index - 1];
      if (!point.hasEvent) return false;
      if (!previous || previous[key] !== point[key]) return true;
      return key === "knownPurchaseValueMinor" && (
        point.unknownCostUnits !== previous.unknownCostUnits || point.unknownCostBottles !== previous.unknownCostBottles
      );
    }), {
      id: `${key}-change`, x, y: key, key: "at", fill: color, r: 3.5,
    }));

    return defineChart({
      marks: [
        ...lines,
        ...(selected ? [decorative(ruleX([new Date(selected.at)], {
          stroke: "var(--muted-foreground)", strokeDasharray: "3 3",
        }))] : []),
        ...changes,
        ...(kind === "value" ? [decorative(dot(points.filter((point, index) => hasUnknownCost(point) && (
          !index || point.unknownCostUnits !== points[index - 1]?.unknownCostUnits ||
          point.unknownCostBottles !== points[index - 1]?.unknownCostBottles
        )), {
          id: "unknown-cost", x, y: "knownPurchaseValueMinor", key: "at", r: 5.5,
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
            if (kind === "stock" && !Number.isInteger(value)) return "";
            return compact.format(kind === "value" ? value / 100 : value);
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
          const rows = series.map(({ key, label, color }) => ({ label, color, value: format(point[key]) }));
          if (kind === "value" && hasUnknownCost(point)) {
            rows.push({
              label: "Unknown purchase cost", color: unknown,
              value: unknownCostLabel(point),
            });
          }
          return { title: dateTime.format(new Date(point.at)), rows };
        },
      },
    });
  }, [history, kind, selected, series, format]);

  const displayed = selected ?? history.points.at(-1);
  return <section aria-labelledby={heading} className="min-w-0 rounded-xl border bg-card p-3 sm:p-4">
    <h2 id={heading} className="font-semibold">{title} <span className="text-sm font-normal text-muted-foreground">({unit})</span></h2>
    <ul aria-label={selected ? "Values at selected event" : "Latest values"} className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {series.map(({ key, label, color, dashed }) => <li key={key} className="flex items-center gap-2">
        <span aria-hidden="true" className="w-4 border-t-2" style={{ borderColor: color, borderTopStyle: dashed ? "dashed" : "solid" }} />
        {label}{displayed && <strong className="tabular-nums">{format(displayed[key])}</strong>}
      </li>)}
    </ul>
    {kind === "value" && history.points.some(hasUnknownCost) && <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
      <span aria-hidden="true" className="ml-1 size-2 rounded-full border-2" style={{ borderColor: unknown }} />
      {displayed && hasUnknownCost(displayed)
        ? `Unknown purchase cost for ${unknownCostLabel(displayed)}`
        : "Rings flag unknown purchase costs"}
    </p>}
    <Chart definition={definition} height={200} ariaLabel={title}
      ariaDescription="Use the arrow keys to move between changes. Press Enter to select a time and open its events."
      onSelect={(point) => { if (point) onSelect(point.datum); }}
      className="mt-2 [&_svg:focus-visible]:outline-2 [&_svg:focus-visible]:outline-ring" />
  </section>;
}
