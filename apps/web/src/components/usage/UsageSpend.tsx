import type { UsageProviderKind } from "@t3tools/contracts";
import {
  formatDayShort,
  formatHourShort,
  formatPercent,
  formatTokens,
  formatUsd,
} from "@t3tools/shared/usageFormat";
import { isModelCostUnknown, type MergedUsage } from "@t3tools/shared/usageMerge";
import { T, useGT, useLocale, Var } from "gt-react";
import { useId, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

import { InfoIcon } from "~/classicIcons";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { Button, InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { heatRows, type HeatRow } from "./meterReadings";
import { PROVIDER_PRESENTATION } from "./usageProviders";

export interface SpendPeriods {
  /** Day keys (YYYY-MM-DD) or hour starts (ISO), oldest first. */
  readonly keys: readonly string[];
  readonly resolution: "day" | "hour";
  readonly timeZone: string;
  readonly hour12: boolean;
}

/** Cost, tokens and cache savings for the period, then one heat strip per provider. */
export function UsageSpend({
  merged,
  periods,
  busy = false,
  onSetPrice,
}: {
  readonly merged: MergedUsage;
  readonly periods: SpendPeriods;
  readonly busy?: boolean;
  readonly onSetPrice: (model: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [expanded, setExpanded] = useState<UsageProviderKind | null>(null);
  const rows = heatRows(merged, periods.keys, periods.resolution);
  if (rows.length === 0) {
    return (
      <p data-usage-muted-line="">
        <T>No usage in this period</T>
      </p>
    );
  }
  const periodLabel = (key: string) =>
    periods.resolution === "hour"
      ? formatHourShort(key, periods.timeZone, periods.hour12, locale)
      : formatDayShort(key, locale);
  const unpricedShare = merged.costQuality.unpricedShare;
  const axis = [
    { edge: "start", key: periods.keys[0] },
    { edge: "middle", key: periods.keys[Math.floor((periods.keys.length - 1) / 2)] },
    { edge: "end", key: periods.keys.at(-1) },
  ];
  return (
    <div data-usage-spend="" data-busy={busy ? "" : undefined} aria-busy={busy}>
      <dl data-usage-stats="">
        <div>
          <dd>{formatUsd(merged.costUsd, locale)}</dd>
          <dt>
            <T>cost</T>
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
                    API estimate excludes{" "}
                    <Var>{formatPercent(unpricedShare, undefined, locale)}</Var> unpriced records.
                  </T>
                </PopoverPopup>
              </Popover>
            ) : null}
          </dt>
        </div>
        <div>
          <dd>{formatTokens(merged.totalTokens, locale)}</dd>
          <dt>
            <T>tokens</T>
          </dt>
        </div>
        <div>
          <dd>{formatUsd(merged.costQuality.cacheSavingsUsd, locale)}</dd>
          <dt>
            <T>cache saved</T>
          </dt>
        </div>
      </dl>
      <div data-usage-heat="">
        {rows.map((row) => (
          <HeatRowView
            key={row.provider}
            row={row}
            merged={merged}
            periodLabel={periodLabel}
            open={expanded === row.provider}
            onToggle={() =>
              setExpanded((current) => (current === row.provider ? null : row.provider))
            }
            onSetPrice={onSetPrice}
          />
        ))}
        <div data-usage-heat-axis="" aria-hidden>
          {axis.map(({ edge, key }) => (
            <span key={edge}>{key ? periodLabel(key) : ""}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function HeatRowView({
  row,
  merged,
  periodLabel,
  open,
  onToggle,
  onSetPrice,
}: {
  readonly row: HeatRow;
  readonly merged: MergedUsage;
  readonly periodLabel: (key: string) => string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onSetPrice: (model: string) => void;
}) {
  const locale = useLocale();
  const detailId = useId();
  const presentation = PROVIDER_PRESENTATION[row.provider];
  // The same name the provider's meter above uses.
  const label = providerClients.get(presentation.driverKind)?.label ?? presentation.label;
  const models = merged.models
    .filter((model) => model.provider === row.provider)
    .toSorted(
      (left, right) => right.costUsd - left.costUsd || right.totalTokens - left.totalTokens,
    );
  return (
    <div data-usage-heat-row="" data-open={open ? "" : undefined}>
      <button
        type="button"
        data-usage-heat-name=""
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
      <HeatStrip row={row} label={label} periodLabel={periodLabel} />
      <span data-usage-heat-value="">{formatUsd(row.costUsd, locale)}</span>
      <span data-usage-heat-value="" data-usage-muted="">
        {formatTokens(row.totalTokens, locale)}
      </span>
      {open ? (
        <div id={detailId} data-usage-models="">
          {models.map((model) => (
            <div key={model.model} data-usage-model-row="">
              <span data-usage-model-name="">
                <span>{model.model}</span>
                <Button size="xs" variant="ghost-muted" onClick={() => onSetPrice(model.model)}>
                  <T>Set price</T>
                </Button>
              </span>
              <span data-usage-heat-value="">
                {isModelCostUnknown(model) ? (
                  <span data-usage-muted="">
                    <T>Unpriced</T>
                  </span>
                ) : (
                  formatUsd(model.costUsd, locale)
                )}
              </span>
              <span data-usage-heat-value="" data-usage-muted="">
                {formatTokens(model.totalTokens, locale)}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A row of cells, one per day or hour, whose strength is that period's cost. Pointer hover or
 * the arrow keys pick a cell and show its figures above it.
 */
function HeatStrip({
  row,
  label,
  periodLabel,
}: {
  readonly row: HeatRow;
  readonly label: string;
  readonly periodLabel: (key: string) => string;
}) {
  const gt = useGT();
  const locale = useLocale();
  const baseId = useId();
  const [active, setActive] = useState<number | null>(null);
  const count = row.cells.length;
  const cellFigures = (index: number) => {
    const cell = row.cells[index]!;
    return gt`${{ period: periodLabel(cell.key) }}: ${{ cost: formatUsd(cell.costUsd, locale) }}, ${{ tokens: formatTokens(cell.totalTokens, locale) }} tokens`;
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target.closest("[data-index]") : null;
    const index = target ? Number(target.getAttribute("data-index")) : null;
    if (index !== null && Number.isInteger(index) && index !== active) setActive(index);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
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
  const activeCell = active === null ? null : row.cells[active];
  return (
    <div
      role="listbox"
      tabIndex={0}
      aria-label={gt`${{ provider: label }} cost by period`}
      aria-activedescendant={active === null ? undefined : `${baseId}-${active}`}
      data-usage-strip=""
      style={{ "--usage-cells": count } as CSSProperties}
      data-dense={count > 45 ? "" : undefined}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setActive(null)}
      onFocus={() => setActive((current) => current ?? count - 1)}
      onBlur={() => setActive(null)}
      onKeyDown={onKeyDown}
    >
      {row.cells.map((cell, index) => (
        <span
          key={cell.key}
          id={`${baseId}-${index}`}
          role="option"
          aria-selected={index === active}
          aria-label={cellFigures(index)}
          data-index={index}
          data-usage-cell=""
          data-active={index === active ? "" : undefined}
          style={{ "--usage-strength": cell.strength } as CSSProperties}
        />
      ))}
      {activeCell && active !== null ? (
        <span
          aria-hidden
          data-usage-cell-card=""
          style={
            {
              "--usage-at": `${((active + 0.5) / count) * 100}%`,
            } as CSSProperties
          }
        >
          <span>{periodLabel(activeCell.key)}</span>
          <span>{formatUsd(activeCell.costUsd, locale)}</span>
          <span data-usage-muted="">{formatTokens(activeCell.totalTokens, locale)}</span>
        </span>
      ) : null}
    </div>
  );
}
