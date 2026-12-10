import { defineChart, dot, lineY, ruleX } from "@tanstack/charts";
import { d3Curve } from "@tanstack/charts/d3/shape";
import { decorative } from "@tanstack/charts/mark/decorative";
import { Chart } from "@tanstack/charts/react";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { scaleUtc } from "@tanstack/charts/scales/time";
import { tooltip } from "@tanstack/charts/tooltip";
import { curveStepAfter } from "d3-shape";
import { useId, useMemo } from "react";
import type { HistoryPoint, InventoryHistory } from "@klokkylen/contracts/history";
import type { InventoryFigures, InventoryView } from "@klokkylen/contracts/valuation";
import { formatPrice, formatPriceChange } from "~/catalogue/format";

const oslo = "Europe/Oslo";
const time = new Intl.DateTimeFormat("sv-SE", { hour: "numeric", minute: "2-digit", timeZone: oslo });
const day = new Intl.DateTimeFormat("sv-SE", { month: "short", day: "numeric", timeZone: oslo });
const month = new Intl.DateTimeFormat("sv-SE", { month: "short", year: "numeric", timeZone: oslo });
const dateTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: oslo });
const count = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 2 });
const signedCount = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
const compact = new Intl.NumberFormat("sv-SE", { notation: "compact", maximumFractionDigits: 1 });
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
    formatChange: formatPriceChange,
  },
  stock: {
    title: "Lagermängd",
    unit: "Enheter",
    series: [
      { key: "stockSize", label: "I lager", color: primary, dashed: false },
    ],
    format: count.format,
    formatChange: signedCount.format,
  },
} satisfies Record<string, {
  title: string;
  unit: string;
  series: { key: keyof InventoryFigures; label: string; color: string; dashed?: boolean }[];
  format: (value: number) => string;
  formatChange: (value: number) => string;
}>;

export function HistoryChart({ kind, view, history, selected, onSelect }: {
  kind: keyof typeof charts;
  view: InventoryView;
  history: InventoryHistory;
  selected: HistoryPoint | undefined;
  onSelect: (point: HistoryPoint) => void;
}) {
  const heading = useId();
  const { title, unit, series, format, formatChange } = charts[kind];
  const displayedUnit = view === "liquor" && kind === "stock"
    ? "Standardglas"
    : unit;
  const items = view === "drinks" ? "drycker" : "flaskor";
  const definition = useMemo(() => {
    const points = history.points;
    const x = (point: HistoryPoint) => new Date(point.at);
    const start = new Date(history.from);
    const end = new Date(history.through);
    const spanDays = (end.valueOf() - start.valueOf()) / 86_400_000;
    const tickDate = spanDays <= 1 ? time : spanDays > 120 ? month : day;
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
          axis: { ticks: { count: 3, format: tickDate.format } },
        },
        y: {
          scale: scaleLinear().domain([0, max]),
          nice: true,
          grid: true,
          axis: { ticks: { count: 4, format: (value) => {
            if (kind === "stock" && view === "drinks" && !Number.isInteger(value)) return "";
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
              label: `Okänt inköpsvärde (${items})`, color: unknown,
              value: count.format(figures.unknownCost),
            });
          }
          if (kind === "value" && figures.missingSellingPrice > 0) {
            rows.push({
              label: `Försäljningspris saknas (${items})`, color: unknown,
              value: count.format(figures.missingSellingPrice),
            });
          }
          if (view === "liquor" && figures.unknownMeasurements > 0) {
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
  const start = history.points[0]?.inventory[view];
  const summary = selected ? "Värden vid vald händelse" : "Förändring under perioden";

  function summaryValue(key: keyof InventoryFigures) {
    const value = displayed?.[key];
    if (value == null) return "Ej tillgängligt";
    if (selected) return format(value);
    const initial = start?.[key];
    return initial == null ? "Ej tillgängligt" : formatChange(value - initial);
  }

  return <section aria-labelledby={heading} className="min-w-0 rounded-xl border bg-card p-3 sm:p-4">
    <h3 id={heading} className="font-semibold">{title} <span className="text-sm font-normal text-muted-foreground">({displayedUnit})</span></h3>
    <p className="mt-1 text-xs text-muted-foreground">{summary}</p>
    <ul aria-live="polite" aria-atomic="true" aria-label={summary} className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {series.map(({ key, label, color, dashed }) => <li key={key} className="flex items-center gap-2">
        <span aria-hidden="true" className="w-4 border-t-2" style={{ borderColor: color, borderTopStyle: dashed ? "dashed" : "solid" }} />
        {label}{displayed && <strong className="tabular-nums">{summaryValue(key)}</strong>}
      </li>)}
    </ul>
    {kind === "value" && history.points.some((point) => point.inventory[view].unknownCost > 0) && <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
      <span aria-hidden="true" className="ml-1 size-2 rounded-full border-2" style={{ borderColor: unknown }} />
      {displayed && displayed.unknownCost > 0
        ? `Okänt inköpsvärde (${items}) ${count.format(displayed.unknownCost)}`
        : "Cirklar markerar okända inköpsvärden"}
    </p>}
    {kind === "stock" && view === "liquor" && displayed && displayed.unknownMeasurements > 0 && <p className="mt-1 text-sm text-muted-foreground">
      Volym eller alkoholhalt saknas (flaskor): {count.format(displayed.unknownMeasurements)}.
    </p>}
    <Chart definition={definition} height={200} ariaLabel={title}
      ariaDescription="Använd piltangenterna för att gå mellan ändringar. Tryck på Retur för att visa värdena vid den valda tidpunkten."
      onSelect={(point) => { if (point) onSelect(point.datum); }}
      className="mt-2 [&_svg:focus-visible]:outline-2 [&_svg:focus-visible]:outline-ring" />
  </section>;
}
