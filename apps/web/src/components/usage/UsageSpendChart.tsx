import type { UsageProviderKind } from "@t3tools/contracts";
import type { DailyTotals, HourlyTotals, MergedUsage } from "@t3tools/shared/usageMerge";
import { T, useGT } from "gt-react";
import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { PROVIDER_ORDER, PROVIDER_PRESENTATION } from "./usageProviders";

// The daily chart the usage page has always had: one smooth area per provider, layered from zero,
// in the provider's color, showing cost or tokens.

const VIEW_WIDTH = 960;
const TICK_COUNT = 2;
const PLOT_TOP = 6;
const PLOT_HEIGHT = 200;

export type SpendMetric = "cost" | "tokens";

interface Point {
  readonly x: number;
  readonly y: number;
}

function periodValue(
  entry: DailyTotals | HourlyTotals | undefined,
  provider: UsageProviderKind,
  metric: SpendMetric,
): number {
  const totals = entry?.byProvider.get(provider);
  if (totals === undefined) return 0;
  return metric === "tokens" ? totals.totalTokens : totals.costUsd;
}

/** Totals by period key: day keys for days, hour starts for hours. */
export function totalsByPeriod(
  merged: Pick<MergedUsage, "daily" | "hourly">,
  resolution: "day" | "hour",
): ReadonlyMap<string, DailyTotals | HourlyTotals> {
  return new Map<string, DailyTotals | HourlyTotals>(
    resolution === "hour"
      ? merged.hourly.map((entry) => [entry.hourStart, entry])
      : merged.daily.map((entry) => [entry.day, entry]),
  );
}

function monotoneTangents(points: readonly Point[]): readonly number[] {
  const count = points.length;
  if (count < 2) return [0];
  const slopes: number[] = [];
  for (let index = 0; index < count - 1; index += 1) {
    const dx = (points[index + 1]?.x ?? 0) - (points[index]?.x ?? 0);
    const dy = (points[index + 1]?.y ?? 0) - (points[index]?.y ?? 0);
    slopes.push(dx === 0 ? 0 : dy / dx);
  }
  const tangents: number[] = Array.from({ length: count }, () => 0);
  tangents[0] = slopes[0] ?? 0;
  tangents[count - 1] = slopes[count - 2] ?? 0;
  for (let index = 1; index < count - 1; index += 1) {
    const previous = slopes[index - 1] ?? 0;
    const next = slopes[index] ?? 0;
    tangents[index] = previous * next <= 0 ? 0 : (previous + next) / 2;
  }
  for (let index = 0; index < count - 1; index += 1) {
    const slope = slopes[index] ?? 0;
    if (slope === 0) {
      tangents[index] = 0;
      tangents[index + 1] = 0;
      continue;
    }
    const a = (tangents[index] ?? 0) / slope;
    const b = (tangents[index + 1] ?? 0) / slope;
    const magnitude = a * a + b * b;
    if (magnitude > 9) {
      const scale = 3 / Math.sqrt(magnitude);
      tangents[index] = scale * a * slope;
      tangents[index + 1] = scale * b * slope;
    }
  }
  return tangents;
}

/** A monotone cubic through the points, so a smooth line never overshoots a day's value. */
export function curvePath(points: readonly Point[]): string {
  const first = points[0];
  if (first === undefined || points.length < 2) return "";
  const tangents = monotoneTangents(points);
  let path = `M${first.x.toFixed(2)},${first.y.toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index]!;
    const to = points[index + 1]!;
    const dx = to.x - from.x;
    const c1y = from.y + ((tangents[index] ?? 0) * dx) / 3;
    const c2y = to.y - ((tangents[index + 1] ?? 0) * dx) / 3;
    path += ` C${(from.x + dx / 3).toFixed(2)},${c1y.toFixed(2)} ${(to.x - dx / 3).toFixed(2)},${c2y.toFixed(2)} ${to.x.toFixed(2)},${to.y.toFixed(2)}`;
  }
  return path;
}

function niceScale(peak: number, count: number, minStep: number) {
  if (peak <= 0) return { max: 0, ticks: [0] as readonly number[] };
  const rawStep = peak / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const step = Math.max(
    (normalized > 5 ? 10 : normalized > 2 ? 5 : normalized > 1 ? 2 : 1) * magnitude,
    minStep,
  );
  const max = Math.ceil(peak / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= max + step * 1e-6; value += step) ticks.push(value);
  return { max, ticks: ticks as readonly number[] };
}

interface Series {
  readonly provider: UsageProviderKind;
  readonly line: string;
  readonly area: string;
}

/** Areas for each provider over the periods, biggest first so smaller ones draw on top. */
export function spendSeries(
  keys: readonly string[],
  byPeriod: ReadonlyMap<string, DailyTotals | HourlyTotals>,
  providers: readonly UsageProviderKind[],
  metric: SpendMetric,
  height: number,
) {
  const values = providers.map((provider) =>
    keys.map((key) => periodValue(byPeriod.get(key), provider, metric)),
  );
  // Layered series each start at zero; summing peaks would waste plot height.
  const peak = Math.max(0, ...values.flat());
  // Labels show whole tokens or whole cents, so finer steps would repeat a label.
  const scale = niceScale(peak, TICK_COUNT, metric === "tokens" ? 1 : 0.01);
  const stepX = keys.length < 2 ? 0 : VIEW_WIDTH / (keys.length - 1);
  const toY = (value: number) =>
    scale.max === 0 ? height : height - (value / scale.max) * (height - PLOT_TOP);
  const series = providers
    .map((provider, slot) => {
      const points = values[slot]!.map((value, index) => ({ x: index * stepX, y: toY(value) }));
      const line =
        points.length === 1
          ? `M0,${points[0]!.y.toFixed(2)} L${VIEW_WIDTH},${points[0]!.y.toFixed(2)}`
          : curvePath(points);
      return {
        provider,
        total: values[slot]!.reduce((sum, value) => sum + value, 0),
        line,
        area: line === "" ? "" : `${line} L${VIEW_WIDTH},${height} L0,${height} Z`,
      };
    })
    .toSorted((left, right) => right.total - left.total);
  return { series: series as readonly Series[], scale, stepX, toY };
}

type DrawnMeasure = ReturnType<typeof spendSeries> & {
  readonly metric: SpendMetric;
  readonly format: (value: number) => string;
};

/** One measure's gridlines, areas and lines, drawn in the shared plot. */
function MeasureLayer({ drawn, shown }: { readonly drawn: DrawnMeasure; readonly shown: boolean }) {
  const { series, scale, toY } = drawn;
  return (
    <g data-usage-measure-layer="" data-metric={drawn.metric} data-shown={shown ? "" : undefined}>
      {scale.ticks.map((tick) => (
        <line
          key={tick}
          data-usage-gridline={tick === 0 ? "base" : ""}
          x1={0}
          x2={VIEW_WIDTH}
          y1={toY(tick)}
          y2={toY(tick)}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {series.map(({ provider, area }) => (
        <path
          key={provider}
          d={area}
          fill={PROVIDER_PRESENTATION[provider].color}
          fillOpacity={0.12}
        />
      ))}
      {series.map(({ provider, line }) => (
        <path
          key={provider}
          d={line}
          fill="none"
          stroke={PROVIDER_PRESENTATION[provider].color}
          strokeWidth={1.75}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

/** One measure's y labels, in the gutter beside the plot. */
function MeasureTicks({ drawn, shown }: { readonly drawn: DrawnMeasure; readonly shown: boolean }) {
  const { scale, toY, format } = drawn;
  return (
    <span
      data-usage-measure-layer=""
      data-metric={drawn.metric}
      data-shown={shown ? "" : undefined}
    >
      {scale.ticks.map((tick) => (
        <span key={tick} style={{ top: `${(toY(tick) / PLOT_HEIGHT) * 100}%` }}>
          {tick === 0 ? "0" : format(tick)}
        </span>
      ))}
    </span>
  );
}

/**
 * The period's cost or tokens as one chart. Both measures are drawn as layers, so switching
 * crossfades between them in place. Pointer hover or the arrow keys pick a period, which shows
 * its card beside the cursor line.
 */
export function UsageSpendChart({
  keys,
  byPeriod,
  providers,
  metric,
  formatCost,
  formatTokens,
  periodLabel,
  optionLabel,
  renderCard,
  children,
}: {
  readonly keys: readonly string[];
  readonly byPeriod: ReadonlyMap<string, DailyTotals | HourlyTotals>;
  readonly providers: readonly UsageProviderKind[];
  /** The measure the chart shows. */
  readonly metric: SpendMetric;
  readonly formatCost: (value: number) => string;
  readonly formatTokens: (value: number) => string;
  /** The short axis label for a period. */
  readonly periodLabel: (key: string) => string;
  /** What a screen reader hears for a period. */
  readonly optionLabel: (index: number) => string;
  readonly renderCard: (index: number) => ReactNode;
  /** Carried after the plot for screen readers, such as a table of the same figures. */
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const baseId = useId();
  const plotRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const count = keys.length;
  const ordered = PROVIDER_ORDER.filter((provider) => providers.includes(provider));
  const measures: readonly DrawnMeasure[] = (
    [
      { metric: "cost", format: formatCost },
      { metric: "tokens", format: formatTokens },
    ] as const
  ).map((measure) => ({
    ...measure,
    ...spendSeries(keys, byPeriod, ordered, measure.metric, PLOT_HEIGHT),
  }));

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const plot = plotRef.current;
    if (plot === null || count === 0) return;
    const bounds = plot.getBoundingClientRect();
    if (bounds.width === 0) return;
    const fraction = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    const index = Math.min(count - 1, Math.round(fraction * (count - 1)));
    if (index !== active) setActive(index);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const current = active ?? count - 1;
    const next =
      event.key === "ArrowLeft"
        ? Math.max(0, current - 1)
        : event.key === "ArrowRight"
          ? Math.min(count - 1, current + 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? count - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
  };
  const at = active === null ? 0 : count < 2 ? 0.5 : active / (count - 1);
  const stepX = measures[0]!.stepX;
  const activeX = active === null ? null : count < 2 ? VIEW_WIDTH / 2 : active * stepX;
  const axis = [
    { edge: "start", key: keys[0] },
    { edge: "middle", key: keys[Math.floor((count - 1) / 2)] },
    { edge: "end", key: keys.at(-1) },
  ];

  return (
    <div
      role="listbox"
      tabIndex={0}
      aria-label={gt`Cost and tokens by period`}
      aria-activedescendant={active === null ? undefined : `${baseId}-${active}`}
      data-usage-chart=""
      data-metric={metric}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setActive(null)}
      onFocus={() => setActive((current) => current ?? count - 1)}
      onBlur={() => setActive(null)}
      onKeyDown={onKeyDown}
    >
      <div data-usage-chart-grid="">
        <div data-usage-chart-ticks="" aria-hidden>
          {measures.map((measure) => (
            <MeasureTicks key={measure.metric} drawn={measure} shown={measure.metric === metric} />
          ))}
        </div>
        <div ref={plotRef} data-usage-plot="">
          <svg viewBox={`0 0 ${VIEW_WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none" aria-hidden>
            {measures.map((measure) => (
              <MeasureLayer
                key={measure.metric}
                drawn={measure}
                shown={measure.metric === metric}
              />
            ))}
            {activeX === null ? null : (
              <line
                data-usage-chart-cursor=""
                x1={activeX}
                x2={activeX}
                y1={0}
                y2={PLOT_HEIGHT}
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
          {active === null ? null : (
            <div
              aria-hidden
              data-usage-day-card=""
              data-side={at <= 0.5 ? "right" : "left"}
              style={{ "--usage-at": `${at * 100}%` } as CSSProperties}
            >
              {renderCard(active)}
            </div>
          )}
        </div>
        <div data-usage-chart-axis="" aria-hidden>
          {axis.map(({ edge, key }) => (
            <span key={edge}>{key === undefined ? "" : periodLabel(key)}</span>
          ))}
        </div>
      </div>
      {keys.map((key, index) => (
        <span
          key={key}
          id={`${baseId}-${index}`}
          role="option"
          aria-selected={index === active}
          aria-label={optionLabel(index)}
          className="sr-only"
        />
      ))}
      {children}
    </div>
  );
}

/** The same figures for screen readers: one row per period, a column per provider. */
export function SpendTable({
  caption,
  keys,
  byPeriod,
  providers,
  periodLabel,
  format,
}: {
  readonly caption: string;
  readonly keys: readonly string[];
  readonly byPeriod: ReadonlyMap<string, DailyTotals | HourlyTotals>;
  readonly providers: readonly UsageProviderKind[];
  readonly periodLabel: (key: string) => string;
  readonly format: (cost: number, tokens: number) => string;
}) {
  // sr-only sits on a wrapper: Firefox does not clip a table's caption by the table's own box.
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">
              <T>Period</T>
            </th>
            {providers.map((provider) => (
              <th key={provider} scope="col">
                {PROVIDER_PRESENTATION[provider].label}
              </th>
            ))}
            <th scope="col">
              <T>Total</T>
            </th>
          </tr>
        </thead>
        <tbody>
          {keys.map((key) => {
            const entry = byPeriod.get(key);
            return (
              <tr key={key}>
                <th scope="row">{periodLabel(key)}</th>
                {providers.map((provider) => {
                  const totals = entry?.byProvider.get(provider);
                  return (
                    <td key={provider}>{format(totals?.costUsd ?? 0, totals?.totalTokens ?? 0)}</td>
                  );
                })}
                <td>{format(entry?.costUsd ?? 0, entry?.totalTokens ?? 0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
