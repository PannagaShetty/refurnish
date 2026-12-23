import type { ServerProvider } from "@t3tools/contracts";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { memo } from "react";
import * as Schema from "effect/Schema";
import { TriangleAlertIcon, XIcon } from "~/classicIcons";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { useServerConfigs } from "../../state/entities";
import { useEnvironmentProviders } from "../../state/environments";
import {
  type LimitReading,
  limitResetsAt,
  limitTone,
  tightestLimit,
} from "../chat/ThreadDetailsUsage.logic";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { readUsagePagePreferences, saveUsagePagePreferences } from "../usage/usagePagePreferences";

const DISMISSALS_KEY = "t3code:usage-limit-dismissals";
const Dismissals = Schema.Array(Schema.Struct({ limit: Schema.String, until: Schema.Number }));
const NO_DISMISSALS: typeof Dismissals.Type = [];
const DAY_MS = 24 * 60 * 60 * 1000;

const limitKey = (driver: string, reading: LimitReading) =>
  `${driver}:${reading.window.kind}:${reading.window.label}`;

/**
 * One row under the thread list while any account's tightest limit is low, using the figure and
 * threshold the thread details panel colors. It reads pushed snapshots and sends no requests.
 * Dismissing it hides that limit until it resets; another low limit still shows.
 */
export const SidebarUsageLimitWarning = memo(function SidebarUsageLimitWarning() {
  const gt = useGT();
  const m = useMessages();
  const configs = useServerConfigs();
  const providersByEnvironment = useEnvironmentProviders();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const [dismissals, setDismissals] = useLocalStorage(DISMISSALS_KEY, NO_DISMISSALS, Dismissals);
  const dismissed = new Set(
    dismissals.filter((entry) => entry.until > now).map((entry) => entry.limit),
  );
  let lowest: { reading: LimitReading; driver: ServerProvider["driver"] } | null = null;
  for (const [environmentId, config] of configs) {
    const providers = providersByEnvironment.get(environmentId) ?? [];
    for (const provider of providers) {
      if (!provider.enabled) continue;
      const reading = tightestLimit(
        provider.instanceId,
        null,
        providers,
        config.usageLimitSources ?? [],
        now,
        showUsed,
      );
      if (reading !== null && dismissed.has(limitKey(provider.driver, reading))) continue;
      if (reading !== null && (lowest === null || reading.left < lowest.reading.left)) {
        lowest = { reading, driver: provider.driver };
      }
    }
  }
  if (lowest === null || limitTone(lowest.reading.left, false) === null) return null;
  const { reading, driver } = lowest;
  const provider = providerClients.get(driver)?.label ?? driver;
  // "Session" and "Weekly" read as part of the sentence; a model's own allowance keeps its name.
  const windowLabel =
    reading.window.label.toLowerCase() === reading.window.kind
      ? reading.window.label.toLowerCase()
      : reading.window.label;
  const resetsAt = limitResetsAt(reading);
  const resetAt = resetsAt ? Date.parse(resetsAt) : Number.NaN;
  const duration = resetAt > now ? formatDuration(resetAt - now, m) : null;
  const value = showUsed
    ? gt`${{ used: reading.displayed }}% used`
    : gt`${{ left: reading.displayed }}% left`;
  const dismiss = () =>
    setDismissals((current) => [
      ...current.filter((entry) => entry.until > now && entry.limit !== limitKey(driver, reading)),
      { limit: limitKey(driver, reading), until: resetAt > now ? resetAt : now + DAY_MS },
    ]);
  return (
    <div className="group/usage-warning relative mx-(--sidebar-content-inset) mb-1.5 shrink-0 group-data-[collapsible=icon]:hidden">
      <Link
        to="/usage"
        data-sidebar-usage-limit-warning
        onClick={() => {
          saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
          if (isMobile) setOpenMobile(false);
        }}
        aria-label={[
          gt`${{ provider }} ${{ window: windowLabel }}: ${{ value }}`,
          ...(duration ? [gt`Resets in ${{ duration }}`] : []),
          gt`Open usage`,
        ].join(". ")}
        className="flex h-8 items-center gap-2.5 rounded-lg bg-warning/12 px-2 any-pointer-coarse:pe-8 text-sm font-medium text-sidebar-foreground/85 outline-none hover:bg-warning/18 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-warning-foreground" />
        <span className="min-w-0 truncate">
          {provider} {windowLabel}
        </span>
        <span className="ms-auto shrink-0 font-normal whitespace-nowrap text-muted-foreground tabular-nums not-any-pointer-coarse:group-any-hover/usage-warning:invisible not-any-pointer-coarse:group-has-[button:focus-visible]/usage-warning:invisible">
          {showUsed ? value : `${reading.displayed}%`}
          {duration ? ` · ${duration}` : null}
        </span>
      </Link>
      {/* Takes the figure's place on hover, so the name keeps its room. Touch shows both. */}
      <span className="absolute inset-y-0 end-1 flex items-center opacity-0 group-any-hover/usage-warning:opacity-100 has-[:focus-visible]:opacity-100 any-pointer-coarse:opacity-100">
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-micro"
              variant="ghost-muted"
              aria-label={gt`Hide until it resets`}
              onClick={dismiss}
            />
          }
          label={gt`Hide until it resets`}
        >
          <XIcon className="size-3" />
        </SharedTooltipTrigger>
      </span>
    </div>
  );
});
