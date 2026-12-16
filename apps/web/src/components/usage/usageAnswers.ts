import type { ProviderDriverKind, ServerProviderUsageWindow } from "@t3tools/contracts";
import {
  collectHttpQuotaSources,
  collectLimitAccounts,
  sortUsageWindows,
  type LimitAccount,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import {
  formatDayShort,
  formatPercent,
  formatTokens,
  formatUsd,
} from "@t3tools/shared/usageFormat";
import { isModelCostUnknown, type MergedUsage, type ModelTotals } from "@t3tools/shared/usageMerge";
import { mSource, msg, plural, part } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";
import { limitReading, limitTone, type LimitReading } from "../chat/ThreadDetailsUsage.logic";
import { accountInitials } from "./UsageLimitsPooled";

/** The page's answer: one sentence built from the data, then one muted line under it. */
export interface UsageAnswer {
  readonly line: string;
  readonly detail: string | null;
}

export interface LimitRowWindow {
  readonly key: string;
  readonly label: string;
  readonly kind: ServerProviderUsageWindow["kind"];
  readonly reading: LimitReading;
  /** Epoch ms of the next reset, or null when the window does not say. */
  readonly resetsAt: number | null;
}

/** One account on the Limits view: its tightest window up front, every window behind a click. */
export interface LimitRow {
  readonly key: string;
  /** Null for a quota read from a usage hub, which names no agent. */
  readonly driver: ProviderDriverKind | null;
  readonly name: string;
  /** Tells apart several accounts of one provider, such as "MA" and "AS". */
  readonly tag: string | null;
  readonly accentColor: string | undefined;
  readonly account: LimitAccount | null;
  readonly windows: readonly LimitRowWindow[];
  readonly headline: LimitRowWindow;
}

function rowWindow(
  key: string,
  window: ServerProviderUsageWindow,
  now: number,
  showUsed: boolean,
): LimitRowWindow {
  const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
  return {
    key,
    label: window.label,
    kind: window.kind,
    reading: limitReading(window, now, showUsed),
    resetsAt: Number.isFinite(resetsAt) ? resetsAt : null,
  };
}

function tightest(windows: readonly LimitRowWindow[]): LimitRowWindow | null {
  let found: LimitRowWindow | null = null;
  for (const window of windows) {
    if (found === null || window.reading.left < found.reading.left) found = window;
  }
  return found;
}

/** Most left first; among equals, the one back sooner. */
function compareRows(left: LimitRow, right: LimitRow) {
  return (
    right.headline.reading.left - left.headline.reading.left ||
    (left.headline.resetsAt ?? Number.POSITIVE_INFINITY) -
      (right.headline.resetsAt ?? Number.POSITIVE_INFINITY) ||
    left.name.localeCompare(right.name)
  );
}

/**
 * Every account with readable limits, read the way the thread details panel and the model picker
 * read them: `limitReading` per window, the lowest one as the account's figure.
 */
export function collectLimitRows(
  presentations: LimitPresentations,
  now: number,
  showUsed: boolean,
  providerLabel: (driver: ProviderDriverKind) => string,
): readonly LimitRow[] {
  const rows: LimitRow[] = [];
  for (const account of collectLimitAccounts(presentations)) {
    const windows = sortUsageWindows(account.driver, account.limits.windows).map((window) =>
      rowWindow(`${window.kind}:${window.id}`, window, now, showUsed),
    );
    const headline = tightest(windows);
    if (headline === null) continue;
    rows.push({
      key: account.key,
      driver: account.driver,
      name: account.displayName ?? providerLabel(account.driver),
      tag: null,
      accentColor: account.accentColor,
      account,
      windows,
      headline,
    });
  }
  for (const source of collectHttpQuotaSources(presentations)) {
    for (const quota of source.quotaAccounts ?? []) {
      const windows = quota.windows.map((window) =>
        rowWindow(`${window.kind}:${window.id}`, window, now, showUsed),
      );
      const headline = tightest(windows);
      if (headline === null) continue;
      rows.push({
        key: `${source.key}:${quota.id}`,
        driver: source.accounts[0]?.driver ?? null,
        name: quota.label,
        tag: null,
        accentColor: undefined,
        account: null,
        windows,
        headline,
      });
    }
  }
  // A tag only where one provider has several accounts and the name alone cannot tell them apart.
  const sameName = new Map<string, number>();
  for (const row of rows) sameName.set(row.name, (sameName.get(row.name) ?? 0) + 1);
  return rows
    .map((row) =>
      (sameName.get(row.name) ?? 0) > 1 && row.account?.email
        ? { ...row, tag: accountInitials(row.account.email) }
        : row,
    )
    .toSorted(compareRows);
}

export function limitRowName(row: Pick<LimitRow, "name" | "tag">) {
  return row.tag ? `${row.name} ${row.tag}` : row.name;
}

export const isOut = (row: LimitRow) => row.headline.reading.left <= 0;
export const isLow = (row: LimitRow) =>
  !isOut(row) && limitTone(row.headline.reading.left, false) !== null;

/** Why the Limits view has no rows, in the order the page checks them. */
export type LimitsEmptyReason =
  | "loading"
  | "disconnected"
  | "needsAccess"
  | "signedOut"
  | "external"
  | "unreadable"
  | "none";

export function windowPhrase(window: LimitRowWindow, resolve: MessageResolver = mSource) {
  switch (window.kind) {
    case "session":
      return resolve(msg({ context: "a usage limit window: its five hour session" })`its session`);
    case "weekly":
      return resolve(msg({ context: "a usage limit window: its week" })`its week`);
    case "monthly":
      return resolve(msg({ context: "a usage limit window: its month" })`its month`);
    default:
      return resolve(
        msg({ context: "a named usage limit, such as a model's own allowance" })`its ${{
          label: window.label,
        }} limit`,
      );
  }
}

function list(names: readonly string[], locale: string | undefined) {
  try {
    return new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
  } catch {
    return names.join(", ");
  }
}

function resetIn(window: LimitRowWindow, now: number, resolve: MessageResolver) {
  return window.resetsAt !== null && window.resetsAt > now
    ? formatDuration(window.resetsAt - now, resolve)
    : null;
}

export function limitsAnswer(
  input:
    | { readonly rows: readonly LimitRow[]; readonly empty?: undefined }
    | { readonly rows?: undefined; readonly empty: LimitsEmptyReason },
  {
    now,
    showUsed,
    locale,
    resolve = mSource,
  }: {
    readonly now: number;
    readonly showUsed: boolean;
    readonly locale?: string | undefined;
    readonly resolve?: MessageResolver;
  },
): UsageAnswer {
  const rows = input.rows ?? [];
  if (rows.length === 0) return emptyLimitsAnswer(input.empty ?? "none", resolve);

  const say = (row: LimitRow) => {
    const name = limitRowName(row);
    const window = windowPhrase(row.headline, resolve);
    const percent = row.headline.reading.displayed;
    return { name, window, percent };
  };

  if (rows.length === 1) {
    const row = rows[0]!;
    const { name, window, percent } = say(row);
    const back = resetIn(row.headline, now, resolve);
    if (isOut(row)) {
      return {
        line: resolve(msg`${{ name }} is out of ${{ window }}.`),
        detail: back ? resolve(msg`It's back in ${{ back }}.`) : null,
      };
    }
    const line = showUsed
      ? resolve(msg`${{ name }} has used ${{ percent }}% of ${{ window }}.`)
      : isLow(row)
        ? resolve(msg`${{ name }} is down to ${{ percent }}% of ${{ window }}.`)
        : resolve(msg`${{ name }} has ${{ percent }}% of ${{ window }} left.`);
    return { line, detail: back ? resolve(msg`It resets in ${{ back }}.`) : null };
  }

  const out = rows.filter(isOut);
  const low = rows.filter(isLow);

  if (out.length === rows.length) {
    const first = rows
      .filter((row) => resetIn(row.headline, now, resolve) !== null)
      .toSorted((left, right) => left.headline.resetsAt! - right.headline.resetsAt!)[0];
    const back = first ? resetIn(first.headline, now, resolve) : null;
    return {
      line: resolve(msg`Every account is out.`),
      detail:
        first && back
          ? resolve(msg`${{ name: limitRowName(first) }} is back first, in ${{ back }}.`)
          : null,
    };
  }

  if (out.length === 0 && low.length === 0) {
    const lowest = rows.at(-1)!;
    const { name, window, percent } = say(lowest);
    return {
      line: resolve(
        msg`${plural(
          { count: rows.length },
          {
            one: part`The account has room.`,
            other: part`All ${{ count: rows.length }} accounts have room.`,
          },
        )}`,
      ),
      detail: showUsed
        ? resolve(msg`${{ name }} has used the most, ${{ percent }}% of ${{ window }}.`)
        : resolve(msg`${{ name }} is lowest, at ${{ percent }}% of ${{ window }}.`),
    };
  }

  // Some are low or out and at least one is not out: lead with the one that has the most left.
  const best = rows[0]!;
  const { name, window, percent } = say(best);
  const line = showUsed
    ? resolve(msg`${{ name }} has used ${{ percent }}% of ${{ window }}.`)
    : isLow(best)
      ? resolve(msg`${{ name }} has only ${{ percent }}% of ${{ window }} left.`)
      : resolve(msg`${{ name }} has ${{ percent }}% of ${{ window }} left.`);
  const others = low.filter((row) => row !== best);
  const parts: string[] = [];
  if (out.length > 0) {
    const names = list(out.map(limitRowName), locale);
    parts.push(
      out.length === 1 ? resolve(msg`${{ names }} is out.`) : resolve(msg`${{ names }} are out.`),
    );
  }
  if (others.length === 1) {
    const other = others[0]!;
    const value = other.headline.reading.displayed;
    parts.push(
      showUsed
        ? resolve(msg`${{ name: limitRowName(other) }} is at ${{ value }}% used.`)
        : resolve(msg`${{ name: limitRowName(other) }} is at ${{ value }}%.`),
    );
  } else if (others.length > 1) {
    parts.push(resolve(msg`${{ names: list(others.map(limitRowName), locale) }} are low.`));
  }
  return { line, detail: parts.length > 0 ? parts.join(" ") : null };
}

function emptyLimitsAnswer(reason: LimitsEmptyReason, resolve: MessageResolver): UsageAnswer {
  switch (reason) {
    case "loading":
      return { line: resolve(msg("Reading your limits…")), detail: null };
    case "disconnected":
      return {
        line: resolve(msg("No machine is connected, so there are no limits to read.")),
        detail: null,
      };
    case "needsAccess":
      return {
        line: resolve(msg("T3 Code needs your permission to read limits.")),
        detail: null,
      };
    case "signedOut":
      return {
        line: resolve(msg("Sign in to an agent to see its limits here.")),
        detail: null,
      };
    case "external":
      return {
        line: resolve(msg("These limits can only be read on the provider's site.")),
        detail: null,
      };
    case "unreadable":
      return { line: resolve(msg("Your limits could not be read just now.")), detail: null };
    case "none":
      return {
        line: resolve(msg("None of your agents report limits.")),
        detail: resolve(msg("Subscription sign-ins show their session and weekly limits here.")),
      };
  }
}

export type UsageDataState =
  | { readonly kind: "loading" }
  | { readonly kind: "disconnected" }
  | { readonly kind: "needsAccess" }
  | { readonly kind: "unavailable"; readonly reason: string | null }
  | { readonly kind: "ready"; readonly merged: MergedUsage };

export function periodPhrase(days: number, resolve: MessageResolver = mSource) {
  return days === 1
    ? resolve(msg({ context: "usage period" })`24 hours`)
    : resolve(msg({ context: "usage period" })`${{ days }} days`);
}

/** Models with a known cost, most first. */
export function modelsByCost(models: readonly ModelTotals[]) {
  return models
    .filter((model) => !isModelCostUnknown(model) && model.costUsd > 0)
    .toSorted((left, right) => right.costUsd - left.costUsd);
}

export function modelsByTokens(models: readonly ModelTotals[]) {
  return models
    .filter((model) => model.totalTokens > 0)
    .toSorted(
      (left, right) => right.totalTokens - left.totalTokens || right.costUsd - left.costUsd,
    );
}

function emptyUsageAnswer(
  state: Exclude<UsageDataState, { kind: "ready" }>,
  metric: "cost" | "tokens",
  period: string,
  resolve: MessageResolver,
): UsageAnswer {
  switch (state.kind) {
    case "loading":
      return {
        line:
          metric === "cost"
            ? resolve(msg`Adding up the last ${{ period }}…`)
            : resolve(msg`Counting tokens for the last ${{ period }}…`),
        detail: null,
      };
    case "disconnected":
      return {
        line: resolve(msg("No machine is connected, so there is no usage to count.")),
        detail: null,
      };
    case "needsAccess":
      return { line: resolve(msg("T3 Code needs your permission to read usage.")), detail: null };
    case "unavailable":
      return {
        line: resolve(msg("Usage is not available to this session.")),
        detail: state.reason,
      };
  }
}

export function costAnswer(
  state: UsageDataState,
  days: number,
  { locale, resolve = mSource }: { readonly locale?: string; readonly resolve?: MessageResolver },
): UsageAnswer {
  const period = periodPhrase(days, resolve);
  if (state.kind !== "ready") return emptyUsageAnswer(state, "cost", period, resolve);
  const { merged } = state;
  if (merged.records === 0 && merged.totalTokens === 0) {
    return {
      line: resolve(msg`Nothing ran in the last ${{ period }}.`),
      detail: resolve(msg("Cost shows up here once an agent runs on a connected machine.")),
    };
  }
  const priced = modelsByCost(merged.models);
  if (merged.costUsd < 0.005 || priced.length === 0) {
    return {
      line: resolve(
        msg`The last ${{ period }} used ${{ tokens: formatTokens(merged.totalTokens, locale) }} tokens, and none of them has a price.`,
      ),
      detail: resolve(msg("Set model prices to see what they cost.")),
    };
  }
  const cost = formatUsd(merged.costUsd, locale);
  const line = resolve(msg`The last ${{ period }} cost ${{ cost }}.`);
  const top = priced[0]!;
  const share = top.costUsd / merged.costUsd;
  const model = top.model;
  const detail =
    priced.length === 1
      ? resolve(msg`All of it was ${{ model }}.`)
      : share >= 0.9
        ? resolve(msg`Almost all of it was ${{ model }}.`)
        : share >= 0.5
          ? resolve(msg`${{ model }} is over half of it.`)
          : resolve(
              msg`${{ model }} is the biggest part, at ${{ share: formatPercent(share, 0, locale) }}.`,
            );
  return { line, detail };
}

export function tokensAnswer(
  state: UsageDataState,
  days: number,
  { locale, resolve = mSource }: { readonly locale?: string; readonly resolve?: MessageResolver },
): UsageAnswer {
  const period = periodPhrase(days, resolve);
  if (state.kind !== "ready") return emptyUsageAnswer(state, "tokens", period, resolve);
  const { merged } = state;
  const models = modelsByTokens(merged.models);
  if (merged.totalTokens <= 0 || models.length === 0) {
    return {
      line: resolve(msg`No tokens in the last ${{ period }}.`),
      detail: resolve(msg("Tokens show up here once an agent runs on a connected machine.")),
    };
  }
  const tokens = formatTokens(merged.totalTokens, locale);
  const top = models[0]!;
  const share = top.totalTokens / merged.totalTokens;
  const model = top.model;
  const line =
    models.length === 1
      ? resolve(msg`${{ tokens }} tokens, all on ${{ model }}.`)
      : share >= 0.5
        ? resolve(msg`${{ tokens }} tokens, mostly on ${{ model }}.`)
        : resolve(
            msg`${{ tokens }} tokens across ${{ count: models.length }} models, led by ${{ model }}.`,
          );
  const cacheShare = merged.cachedInputTokens / merged.totalTokens;
  const savings = merged.costQuality.cacheSavingsUsd;
  const percent = formatPercent(cacheShare, 0, locale);
  const detail =
    cacheShare < 0.005
      ? null
      : savings >= 0.01
        ? resolve(
            msg`${{ percent }} were cache reads. They saved ${{ savings: formatUsd(savings, locale) }}.`,
          )
        : resolve(msg`${{ percent }} were cache reads.`);
  return { line, detail };
}

/** The day with the most cost (or tokens), when the period has more than one day with any. */
export function busiestDay(
  merged: MergedUsage,
  metric: "cost" | "tokens",
  { locale, resolve = mSource }: { readonly locale?: string; readonly resolve?: MessageResolver },
): string | null {
  const value = (day: MergedUsage["daily"][number]) =>
    metric === "cost" ? day.costUsd : day.totalTokens;
  const active = merged.daily.filter((day) => value(day) > 0);
  if (active.length < 2) return null;
  const peak = active.reduce((best, day) => (value(day) > value(best) ? day : best));
  const day = formatDayShort(peak.day, locale);
  return metric === "cost"
    ? resolve(msg`Busiest day was ${{ day }}, at ${{ cost: formatUsd(peak.costUsd, locale) }}.`)
    : resolve(
        msg`Busiest day was ${{ day }}, with ${{ tokens: formatTokens(peak.totalTokens, locale) }} tokens.`,
      );
}
