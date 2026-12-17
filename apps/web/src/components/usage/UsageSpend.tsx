import type { UsageBucket, UsageProviderKind } from "@t3tools/contracts";
import {
  formatCount,
  formatDayShort,
  formatHourShort,
  formatPercent,
  formatTokens,
  formatUsd,
} from "@t3tools/shared/usageFormat";
import { formatRelativeHourShort } from "@t3tools/shared/usageFormatCopy";
import {
  isModelCostUnknown,
  splitOutputTokens,
  type MergedUsage,
  type ModelTotals,
} from "@t3tools/shared/usageMerge";
import { T, useGT, useLocale, useMessages, Var, plural, part } from "gt-react";
import { useId, useState } from "react";

import { InfoIcon } from "~/classicIcons";
import { mergeAnsweredUsage, type EnvironmentUsageStatus } from "../../state/usage";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { Button, InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { UsageShareBar } from "./UsageShareBar";
import {
  SpendTable,
  UsageSpendChart,
  curvePath,
  totalsByPeriod,
  type SpendMetric,
} from "./UsageSpendChart";
import {
  cacheHitRate,
  costPerMillionTokens,
  costTypeSegments,
  speedCostSegments,
  tokenTypeSegments,
} from "./usageBreakdown";
import { PROVIDER_PRESENTATION, providersWithUsage, rankProvidersByMetric } from "./usageProviders";

export interface SpendPeriods {
  /** Day keys (YYYY-MM-DD) or hour starts (ISO), oldest first. */
  readonly keys: readonly string[];
  readonly resolution: "day" | "hour";
  readonly timeZone: string;
  readonly hour12: boolean;
  /** The window's end, so hour labels can say today or yesterday. */
  readonly referenceTime?: string | undefined;
}

type Breakdown = (keep: (bucket: UsageBucket) => boolean) => MergedUsage;
type Expanded = UsageProviderKind | "total" | null;

const MAX_CARD_MODELS = 4;

/** The name the provider's meter above uses. */
function providerName(provider: UsageProviderKind) {
  const presentation = PROVIDER_PRESENTATION[provider];
  return providerClients.get(presentation.driverKind)?.label ?? presentation.label;
}

/**
 * The period's cost, tokens and cache savings on one line, then the daily chart (one area per
 * provider) of whichever of cost or tokens was picked from that line, then one row per provider
 * that opens to its models.
 */
export function UsageSpend({
  merged,
  environments,
  periods,
  metric,
  onMetricChange,
  busy = false,
  onSetPrice,
}: {
  readonly merged: MergedUsage;
  /** The environments `merged` came from; a day, provider or model is merged again from them. */
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly periods: SpendPeriods;
  /** What the chart and the share bars show. */
  readonly metric: SpendMetric;
  readonly onMetricChange: (metric: SpendMetric) => void;
  readonly busy?: boolean;
  readonly onSetPrice: (model: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const [expanded, setExpanded] = useState<Expanded>(null);
  const providers = rankProvidersByMetric(
    providersWithUsage(merged.providers),
    merged.providers,
    "cost",
  );
  if (providers.length === 0) {
    return (
      <p data-usage-muted-line="">
        <T>No usage in this period</T>
      </p>
    );
  }
  const breakdown: Breakdown = (keep) => mergeAnsweredUsage(environments, keep);
  const hourly = periods.resolution === "hour";
  const byPeriod = totalsByPeriod(merged, periods.resolution);
  const periodLabel = (key: string) =>
    hourly
      ? formatHourShort(key, periods.timeZone, periods.hour12, locale)
      : formatDayShort(key, locale);
  const longPeriodLabel = (key: string) =>
    hourly && periods.referenceTime !== undefined
      ? formatRelativeHourShort(
          key,
          periods.referenceTime,
          periods.timeZone,
          periods.hour12,
          m,
          locale,
        )
      : periodLabel(key);
  const usd = (value: number) => formatUsd(value, locale);
  const tokens = (value: number) => formatTokens(value, locale);
  const unpricedShare = merged.costQuality.unpricedShare;
  const toggle = (next: Exclude<Expanded, null>) =>
    setExpanded((current) => (current === next ? null : next));

  return (
    <div data-usage-spend="" data-busy={busy ? "" : undefined} aria-busy={busy}>
      <div data-usage-stats="">
        <span data-usage-stat="">
          <button
            type="button"
            data-usage-stat-pick=""
            aria-pressed={metric === "cost"}
            onClick={() => onMetricChange("cost")}
          >
            <span data-usage-stat-figure="">{usd(merged.costUsd)}</span>
            <span data-usage-stat-label="">
              <T>cost</T>
            </span>
          </button>
          {unpricedShare > 0 ? (
            <Popover>
              <PopoverTrigger
                openOnHover
                render={<InlineButton tone="muted" />}
                aria-label={gt`Unpriced usage details`}
              >
                <InfoIcon className="size-3" aria-hidden />
              </PopoverTrigger>
              <PopoverPopup side="top" tooltipStyle>
                <T>
                  API estimate excludes <Var>{formatPercent(unpricedShare, undefined, locale)}</Var>{" "}
                  unpriced records.
                </T>
              </PopoverPopup>
            </Popover>
          ) : null}
        </span>
        <span data-usage-stat="">
          <button
            type="button"
            data-usage-stat-pick=""
            aria-pressed={metric === "tokens"}
            onClick={() => onMetricChange("tokens")}
          >
            <span data-usage-stat-figure="">{tokens(merged.totalTokens)}</span>
            <span data-usage-stat-label="">
              <T>tokens</T>
            </span>
          </button>
        </span>
        <span data-usage-stat="">
          <span data-usage-stat-figure="">{usd(merged.costQuality.cacheSavingsUsd)}</span>
          <span data-usage-stat-label="">
            <T>cache saved</T>
          </span>
        </span>
      </div>

      <UsageSpendChart
        keys={periods.keys}
        byPeriod={byPeriod}
        providers={providers}
        metric={metric}
        formatCost={usd}
        formatTokens={tokens}
        periodLabel={periodLabel}
        optionLabel={(index) => {
          const key = periods.keys[index]!;
          const entry = byPeriod.get(key);
          return gt`${{ period: longPeriodLabel(key) }}: ${{ cost: usd(entry?.costUsd ?? 0) }}, ${{ tokens: tokens(entry?.totalTokens ?? 0) }} tokens`;
        }}
        renderCard={(index) => (
          <PeriodCard
            label={longPeriodLabel(periods.keys[index]!)}
            usage={breakdown((bucket) =>
              hourly
                ? bucket.hourStart === periods.keys[index]
                : bucket.day === periods.keys[index],
            )}
          />
        )}
      >
        <SpendTable
          caption={
            hourly ? gt`Hourly cost and tokens by provider` : gt`Daily cost and tokens by provider`
          }
          keys={periods.keys}
          byPeriod={byPeriod}
          providers={providers}
          periodLabel={longPeriodLabel}
          format={(cost, count) => gt`${{ cost: usd(cost) }}, ${{ tokens: tokens(count) }} tokens`}
        />
      </UsageSpendChart>

      <div data-usage-rows="">
        {providers.map((provider) => (
          <ProviderRow
            key={provider}
            provider={provider}
            merged={merged}
            metric={metric}
            breakdown={breakdown}
            periods={periods}
            open={expanded === provider}
            onToggle={() => toggle(provider)}
            onSetPrice={onSetPrice}
          />
        ))}
        {providers.length > 1 || expanded === "total" ? (
          <TotalRow merged={merged} open={expanded === "total"} onToggle={() => toggle("total")} />
        ) : null}
      </div>
    </div>
  );
}

/** What the chart shows for the hovered or keyed period. */
function PeriodCard({ label, usage }: { readonly label: string; readonly usage: MergedUsage }) {
  const locale = useLocale();
  const m = useMessages();
  const providers = rankProvidersByMetric(
    providersWithUsage(usage.providers),
    usage.providers,
    "cost",
  );
  const models = usage.models.toSorted(
    (left, right) => right.costUsd - left.costUsd || right.totalTokens - left.totalTokens,
  );
  const types = tokenTypeSegments(usage).filter((segment) => segment.value > 0);
  return (
    <>
      <span data-usage-card-head="">
        <span data-usage-muted="">{label}</span>
        <span>
          {formatUsd(usage.costUsd, locale)}{" "}
          <span data-usage-muted="">
            <T>
              <Var>{formatTokens(usage.totalTokens, locale)}</Var> tokens
            </T>
          </span>
        </span>
      </span>
      {providers.length === 0 ? (
        <span data-usage-muted="">
          <T>No usage</T>
        </span>
      ) : (
        <>
          <span data-usage-card-list="">
            {providers.map((provider) => {
              const totals = usage.providers.find((entry) => entry.provider === provider);
              return (
                <span key={provider}>
                  <span data-usage-card-name="">
                    <span
                      data-usage-swatch=""
                      style={{ background: PROVIDER_PRESENTATION[provider].color }}
                    />
                    {providerName(provider)}
                  </span>
                  <span>{formatUsd(totals?.costUsd ?? 0, locale)}</span>
                  <span data-usage-muted="">{formatTokens(totals?.totalTokens ?? 0, locale)}</span>
                </span>
              );
            })}
          </span>
          <span data-usage-card-types="">
            {types.map((segment) => (
              <span key={m(segment.label)}>
                <span data-usage-muted="">{m(segment.label)}</span>{" "}
                {formatTokens(segment.value, locale)}
              </span>
            ))}
          </span>
          <span data-usage-card-list="">
            {models.slice(0, MAX_CARD_MODELS).map((model) => (
              <span key={`${model.provider}:${model.model}`}>
                <span data-usage-card-name="">
                  <span
                    data-usage-swatch=""
                    style={{ background: PROVIDER_PRESENTATION[model.provider].color }}
                  />
                  <span>{model.model}</span>
                </span>
                <span>{modelCost(model, locale)}</span>
                <span data-usage-muted="">{formatTokens(model.totalTokens, locale)}</span>
              </span>
            ))}
            {models.length > MAX_CARD_MODELS ? (
              <span data-usage-muted="">
                <T>
                  <Var>{models.length - MAX_CARD_MODELS}</Var> more models
                </T>
              </span>
            ) : null}
          </span>
        </>
      )}
    </>
  );
}

function modelCost(model: ModelTotals, locale: string) {
  return isModelCostUnknown(model) ? <T>Unpriced</T> : formatUsd(model.costUsd, locale);
}

function ShareCell({ share, color }: { readonly share: number; readonly color: string }) {
  const locale = useLocale();
  return (
    <>
      <span data-usage-row-bar="" aria-hidden>
        <span style={{ width: `${Math.max(share * 100, 0.5)}%`, background: color }} />
      </span>
      <span data-usage-row-value="" data-usage-muted="">
        {formatPercent(share, 0, locale)}
      </span>
    </>
  );
}

/** A part's share of a whole in the charted measure; cost falls back to tokens when unpriced. */
function measureShare(
  metric: SpendMetric,
  part: { readonly costUsd: number; readonly totalTokens: number },
  whole: { readonly costUsd: number; readonly totalTokens: number },
) {
  if (metric === "cost" && whole.costUsd > 0) return part.costUsd / whole.costUsd;
  return whole.totalTokens > 0 ? part.totalTokens / whole.totalTokens : 0;
}

function ProviderRow({
  provider,
  merged,
  metric,
  breakdown,
  periods,
  open,
  onToggle,
  onSetPrice,
}: {
  readonly provider: UsageProviderKind;
  readonly merged: MergedUsage;
  readonly metric: SpendMetric;
  readonly breakdown: Breakdown;
  readonly periods: SpendPeriods;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onSetPrice: (model: string) => void;
}) {
  const locale = useLocale();
  const detailId = useId();
  const presentation = PROVIDER_PRESENTATION[provider];
  const label = providerName(provider);
  const totals = merged.providers.find((entry) => entry.provider === provider);
  const share =
    metric === "cost" && merged.costUsd > 0 ? (totals?.costShare ?? 0) : (totals?.tokenShare ?? 0);
  return (
    <div data-usage-row="" data-open={open ? "" : undefined}>
      <button
        type="button"
        data-usage-row-name=""
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        onClick={onToggle}
      >
        <ProviderInstanceIcon
          driverKind={presentation.driverKind}
          displayName={label}
          indicatorBackground="var(--background)"
          className="size-4"
          iconClassName="size-3.5"
        />
        <span>{label}</span>
      </button>
      <ShareCell share={share} color={presentation.color} />
      <span data-usage-row-value="">{formatUsd(totals?.costUsd ?? 0, locale)}</span>
      <span data-usage-row-value="" data-usage-muted="">
        {formatTokens(totals?.totalTokens ?? 0, locale)}
      </span>
      {open ? (
        <ProviderDetail
          id={detailId}
          provider={provider}
          sessions={totals?.sessions ?? 0}
          merged={merged}
          metric={metric}
          breakdown={breakdown}
          periods={periods}
          onSetPrice={onSetPrice}
        />
      ) : null}
    </div>
  );
}

function ProviderDetail({
  id,
  provider,
  sessions,
  merged,
  metric,
  breakdown,
  periods,
  onSetPrice,
}: {
  readonly id: string;
  readonly provider: UsageProviderKind;
  readonly sessions: number;
  readonly merged: MergedUsage;
  readonly metric: SpendMetric;
  readonly breakdown: Breakdown;
  readonly periods: SpendPeriods;
  readonly onSetPrice: (model: string) => void;
}) {
  const usage = breakdown((bucket) => bucket.provider === provider);
  const providerTotals = merged.providers.find((entry) => entry.provider === provider) ?? {
    costUsd: 0,
    totalTokens: 0,
  };
  const models = merged.models
    .filter((model) => model.provider === provider)
    .toSorted(
      (left, right) => right.costUsd - left.costUsd || right.totalTokens - left.totalTokens,
    );
  return (
    <div id={id} data-usage-detail="">
      <UsageBreakdownBars usage={usage} sessions={sessions} />
      {models.map((model) => (
        <ModelRow
          key={model.model}
          model={model}
          usage={breakdown(
            (bucket) => bucket.provider === provider && bucket.model === model.model,
          )}
          share={measureShare(metric, model, providerTotals)}
          periods={periods}
          onSetPrice={onSetPrice}
        />
      ))}
    </div>
  );
}

/** Cost by type, tokens by type and cost by speed, as the old page's share bars. */
function UsageBreakdownBars({
  usage,
  sessions,
}: {
  readonly usage: MergedUsage;
  readonly sessions: number;
}) {
  const gt = useGT();
  const locale = useLocale();
  const usd = (value: number) => formatUsd(value, locale);
  const formattedSessions = formatCount(sessions, locale);
  return (
    <div data-usage-detail-bars="">
      <UsageShareBar
        label={gt`Cost by type`}
        segments={costTypeSegments(usage.categoryCost)}
        format={usd}
      />
      <UsageShareBar
        label={gt`Tokens by type`}
        segments={tokenTypeSegments(usage)}
        format={(value) => formatTokens(value, locale)}
        aside={
          <span data-usage-muted="">
            {gt`${plural(
              { count: sessions },
              {
                one: part`${{ formatted: formattedSessions }} session`,
                other: part`${{ formatted: formattedSessions }} sessions`,
              },
            )}`}
          </span>
        }
      />
      {usage.speedCost.fast + usage.speedCost.ultrafast > 0 ? (
        <UsageShareBar
          label={gt`Cost by speed`}
          segments={speedCostSegments(usage.speedCost)}
          format={usd}
          aside={
            <span data-usage-muted="">
              <T>
                premium <Var>{usd(usage.speedCost.premium)}</Var>
              </T>
            </span>
          }
        />
      ) : null}
    </div>
  );
}

function ModelRow({
  model,
  usage,
  share,
  periods,
  onSetPrice,
}: {
  readonly model: ModelTotals;
  readonly usage: MergedUsage;
  readonly share: number;
  readonly periods: SpendPeriods;
  readonly onSetPrice: (model: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const costUnknown = isModelCostUnknown(model);
  const hitRate = cacheHitRate(model);
  const perMillion = costPerMillionTokens(model);
  const { thinking, otherOutput } = splitOutputTokens(model.tokens);
  const cost = usage.categoryCost;
  const figure = (label: string, count: number, value?: number) =>
    count > 0 || (value ?? 0) > 0 ? (
      <span key={label}>
        <span data-usage-muted="">{label}</span> {formatTokens(count, locale)}
        {value !== undefined && value > 0 && !costUnknown ? (
          <span data-usage-muted=""> {formatUsd(value, locale)}</span>
        ) : null}
      </span>
    ) : null;
  return (
    <div data-usage-model-row="">
      <span data-usage-model-name="">
        <span>{model.model}</span>
      </span>
      <ModelTrend usage={usage} costUnknown={costUnknown} model={model} periods={periods} />
      <span data-usage-row-value="" data-usage-muted="">
        {formatPercent(share, 0, locale)}
      </span>
      <span data-usage-row-value="">
        {costUnknown ? (
          <span data-usage-muted="">{modelCost(model, locale)}</span>
        ) : (
          modelCost(model, locale)
        )}
      </span>
      <span data-usage-row-value="" data-usage-muted="">
        {formatTokens(model.totalTokens, locale)}
      </span>
      <span data-usage-model-figures="">
        {figure(
          gt({ context: "input tokens" })`Input`,
          model.tokens.uncachedInputTokens,
          cost.input,
        )}
        {figure(gt`Cache read`, model.tokens.cachedInputTokens, cost.cacheRead)}
        {figure(gt`Cache write`, model.tokens.cacheCreationTokens, cost.cacheWrite)}
        {figure(gt`Thinking`, thinking)}
        {figure(gt({ context: "output tokens" })`Output`, otherOutput, cost.output)}
        {hitRate === null ? null : (
          <span>{gt`${{ rate: formatPercent(hitRate, undefined, locale) }} cache hit`}</span>
        )}
        {perMillion === null ? null : (
          <span>{gt`${{ cost: formatUsd(perMillion, locale) }} per 1M`}</span>
        )}
        {model.unpricedTokens > 0 ? (
          <span>
            {gt`${{ tokens: formatTokens(model.unpricedTokens, locale) }} without a price`}
          </span>
        ) : null}
        <Button
          size="xs"
          variant="ghost-muted"
          data-usage-set-price=""
          aria-label={gt`Set price for ${{ model: model.model }}`}
          onClick={() => onSetPrice(model.model)}
        >
          <T>Set price</T>
        </Button>
      </span>
    </div>
  );
}

/** The model's own trend over the period, in its provider's color: cost, or tokens if unpriced. */
function ModelTrend({
  usage,
  model,
  costUnknown,
  periods,
}: {
  readonly usage: MergedUsage;
  readonly model: ModelTotals;
  readonly costUnknown: boolean;
  readonly periods: SpendPeriods;
}) {
  const byPeriod = totalsByPeriod(usage, periods.resolution);
  const values = periods.keys.map((key) => {
    const entry = byPeriod.get(key);
    return costUnknown ? (entry?.totalTokens ?? 0) : (entry?.costUsd ?? 0);
  });
  const peak = Math.max(0, ...values);
  const width = 100;
  const height = 20;
  const step = values.length < 2 ? 0 : width / (values.length - 1);
  const line =
    peak === 0 || values.length < 2
      ? ""
      : curvePath(
          values.map((value, index) => ({
            x: index * step,
            y: height - 1 - (value / peak) * (height - 2),
          })),
        );
  const color = PROVIDER_PRESENTATION[model.provider].color;
  return (
    <span data-usage-model-trend="" aria-hidden>
      {line === "" ? null : (
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
          <path d={`${line} L${width},${height} L0,${height} Z`} fill={color} fillOpacity={0.12} />
          <path
            d={line}
            fill="none"
            stroke={color}
            strokeWidth={1.25}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
    </span>
  );
}

/** Every provider together: the period's tokens and cost by type, speed and sessions. */
function TotalRow({
  merged,
  open,
  onToggle,
}: {
  readonly merged: MergedUsage;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const locale = useLocale();
  const detailId = useId();
  return (
    <div data-usage-row="" data-usage-total-row="" data-open={open ? "" : undefined}>
      <button
        type="button"
        data-usage-row-name=""
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        onClick={onToggle}
      >
        <span data-usage-row-icon-gap="" aria-hidden />
        <span>
          <T>All providers</T>
        </span>
      </button>
      <span />
      <span />
      <span data-usage-row-value="">{formatUsd(merged.costUsd, locale)}</span>
      <span data-usage-row-value="" data-usage-muted="">
        {formatTokens(merged.totalTokens, locale)}
      </span>
      {open ? (
        <div id={detailId} data-usage-detail="">
          <UsageBreakdownBars usage={merged} sessions={merged.sessions} />
        </div>
      ) : null}
    </div>
  );
}
