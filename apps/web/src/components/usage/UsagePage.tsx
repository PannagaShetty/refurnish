import "./UsagePane.css";

import { useAtomValue } from "@effect/atom-react";
import {
  USAGE_CONTRACT_VERSION,
  type EnvironmentId,
  type UsageProviderKind,
} from "@t3tools/contracts";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import {
  updatingProvidersLabel,
  usageEnvironmentProgress,
  usageLoadingState,
} from "@t3tools/client-runtime/state/usage-progress";
import { enumerateDays, enumerateHourStarts, makeWindow } from "@t3tools/shared/usageFormat";
import { formatUsageContractMismatch, usageSourceMessages } from "@t3tools/shared/usageFormatCopy";
import { usesChatGptSharing } from "@t3tools/shared/usageLimits";
import { isCompatibleUsageContractVersion, type MergedUsage } from "@t3tools/shared/usageMerge";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Cause from "effect/Cause";
import { T, useGT, useMessages, plural, part } from "gt-react";
import { Fragment, useEffect, useEffectEvent, useRef, useState } from "react";

import { ChevronDownIcon, CircleAlertIcon, SlidersHorizontalIcon, XIcon } from "~/classicIcons";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { getCommandPaletteOpener } from "../../commandPaletteStore";
import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { isElectron } from "../../env";
import {
  handleHighlightedPinKeyDown,
  isPinnedSectionBoundary,
  useSetEnvironmentPinned,
} from "../../hooks/useEnvironmentPin";
import { useOrderWhileOpen } from "../../hooks/useOrderWhileOpen";
import { usePrimarySettings } from "../../hooks/useSettings";
import { shortcutLabelForCommand } from "../../keybindings";
import { requestWorkspaceContentFocus, workspaceAreaProps } from "../../lib/workspaceFocus";
import { cn } from "../../lib/utils";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { registerCommands } from "../../shortcuts/dispatcher";
import { environmentPresentations } from "../../state/presentation";
import { primaryServerKeybindingsAtom, serverEnvironment } from "../../state/server";
import { useUsage, type EnvironmentUsageStatus } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import { resolveHour12 } from "../../timestampFormat";
import { ProjectPinButton } from "../ProjectPinButton";
import { useCloseAppModal } from "../sidebar/mainAppLocation";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { closeOpenPopups } from "../ui/open-popups";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { UsageAccessQuestion, type UsageAccessPrompt } from "./UsageAccessDialog";
import { UsageMeters } from "./UsageMeters";
import { UsagePriceOverrides } from "./UsagePriceOverrides";
import { UsageSpend } from "./UsageSpend";
import { METRIC_OPTIONS, WINDOW_OPTIONS, resolveUsageShortcut } from "./usageShortcuts";
import { PROVIDER_PRESENTATION } from "./usageProviders";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
  type UsagePagePreferences,
} from "./usagePagePreferences";

// The provider filter left the page: every provider is its own row, so a filter saved by the
// old page must not hide data no control can bring back.
const NO_HIDDEN_PROVIDERS: ReadonlySet<UsageProviderKind> = new Set();

function isUsageWindowDays(value: number): value is UsagePagePreferences["windowDays"] {
  return WINDOW_OPTIONS.some((option) => option.days === value);
}

const providerLabel = (provider: UsageProviderKind) => PROVIDER_PRESENTATION[provider].label;

/**
 * Usage is a pane over the thread it opened from, like Settings, and one page: limits as one
 * meter per provider, then the period's cost, tokens and cache savings over the daily chart and
 * one row per provider. Esc or the close control returns to the thread as it was.
 */
export function UsagePage() {
  const gt = useGT();
  const m = useMessages();
  const closeUsage = useCloseAppModal();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const hour12 = usePrimarySettings((settings) => resolveHour12(settings.timestampFormat));
  const [preferences, setPreferences] = useState(readUsagePagePreferences);
  const paneRef = useRef<HTMLDivElement>(null);
  const limitsRef = useRef<HTMLElement>(null);
  const spendRef = useRef<HTMLElement>(null);
  const contentArea = workspaceAreaProps("usage", 1, gt`Usage content`);
  const [opener] = useState(
    () =>
      getCommandPaletteOpener() ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null),
  );
  const [windowSelection, setWindowSelection] = useState(() => ({
    days: preferences.windowDays,
    window: makeWindow(
      preferences.windowDays,
      undefined,
      preferences.windowDays === 1 ? "hour" : "day",
    ),
  }));
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const [limitsNow, setLimitsNow] = useState(() => Date.now());
  const [priceDialog, setPriceDialog] = useState<{ readonly model?: string } | null>(null);
  const [selectedEnvironmentIds, setSelectedEnvironmentIds] =
    useState<ReadonlySet<EnvironmentId> | null>(null);
  const { days: windowDays, window } = windowSelection;
  const usage = useUsage(window, selectedEnvironmentIds, NO_HIDDEN_PROVIDERS);
  const { environments, selectedEnvironments, shown, isPartial } = usage;
  const merged = shown?.merged ?? usage.merged;
  const shownWindow = shown?.window ?? window;
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const presentationsWithProviders = useAtomValue(
    environmentPresentations.presentationsWithProvidersAtom,
  );
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });

  const isSelected = (environmentId: EnvironmentId) =>
    selectedEnvironmentIds === null || selectedEnvironmentIds.has(environmentId);
  const limitPresentations = new Map(
    [...presentationsWithProviders].filter(([environmentId]) => isSelected(environmentId)),
  );
  const accessPrompts: UsageAccessPrompt[] = selectedEnvironments.flatMap((environment) =>
    environment.accessRequests.map((request) => ({
      environmentId: environment.environmentId,
      environmentLabel: environment.label,
      instanceId: request.instanceId,
      driver: request.driver,
    })),
  );
  const canReadDiagnostics = selectedEnvironments.some(
    (environment) => environment.canReadDiagnostics,
  );
  const showChatGptSharing = [...limitPresentations.values()].some((presentation) =>
    (presentation.serverConfig?.providers ?? []).some(usesChatGptSharing),
  );

  const updatePreferences = (patch: Partial<UsagePagePreferences>) => {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    saveUsagePagePreferences(next);
  };
  // The chart's measure is remembered with the period. Older saves hold "limits", which charts cost.
  const spendMetric = preferences.metric === "tokens" ? "tokens" : "cost";
  const selectSpendMetric = (metric: "cost" | "tokens") => {
    if (metric !== spendMetric) updatePreferences({ metric });
  };
  const selectWindow = (days: number) => {
    if (!isUsageWindowDays(days)) return;
    updatePreferences({ windowDays: days });
    setWindowSelection({ days, window: makeWindow(days, undefined, days === 1 ? "hour" : "day") });
  };

  const refreshLimits = (automatic = false) =>
    // Settled so the clock still advances when a refresh throws.
    settlePromise(() =>
      Promise.all(
        Array.from(presentations, ([environmentId, presentation]) => {
          if (!isSelected(environmentId)) return;
          if (presentation.connection.phase === "connected" && presentation.serverConfig !== null) {
            return refreshUsageLimits(
              environmentId,
              () =>
                refreshProviders({
                  environmentId,
                  input: { limitsOnly: true, fresh: !automatic },
                }),
              automatic,
            );
          }
        }),
      ),
    ).then((result) => {
      setLimitsNow(Date.now());
      if (!AsyncResult.isSuccess(result)) throw Cause.squash(result.cause);
    });

  const refreshAll = () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    const next = makeWindow(windowDays, undefined, windowDays === 1 ? "hour" : "day");
    if (
      next.sinceDay !== window.sinceDay ||
      next.untilDay !== window.untilDay ||
      next.sinceTime !== window.sinceTime ||
      next.untilTime !== window.untilTime
    ) {
      setWindowSelection({ days: windowDays, window: next });
    }
    void Promise.allSettled([
      refreshLimits(),
      canReadDiagnostics ? usage.refresh(next) : null,
    ]).finally(() => {
      refreshingRef.current = false;
      setRefreshing(false);
    });
  };

  // Limits refresh themselves once on open and whenever a machine connects.
  const connectedLimitsEnvironments = environmentIdsKey(
    [...presentations]
      .filter(
        ([environmentId, presentation]) =>
          presentation.connection.phase === "connected" &&
          presentation.serverConfig !== null &&
          isSelected(environmentId),
      )
      .map(([environmentId]) => environmentId),
  );
  // Until the first refresh for these machines settles, empty limits are still loading.
  const [settledLimitsKey, setSettledLimitsKey] = useState<string | null>(null);
  const limitsLoading =
    connectedLimitsEnvironments !== "" && settledLimitsKey !== connectedLimitsEnvironments;
  const autoRefreshLimits = useEffectEvent((key: string) => {
    void refreshLimits(true)
      .catch(() => {})
      .finally(() => setSettledLimitsKey(key));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes provider limits from the server when the page opens or the connected machines change
  useEffect(() => {
    if (connectedLimitsEnvironments) autoRefreshLimits(connectedLimitsEnvironments);
  }, [connectedLimitsEnvironments]);

  const leaveUsage = () => {
    void closeUsage();
    requestAnimationFrame(() => {
      if (opener?.isConnected && opener !== document.body && !opener.closest("[inert]")) {
        opener.focus({ preventScroll: true });
      } else {
        requestWorkspaceContentFocus();
      }
    });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the pane on open, as Settings does; popups opened before it would stay drawn over it
  useEffect(() => {
    closeOpenPopups();
    paneRef.current?.focus({ preventScroll: true });
  }, []);

  // The page's own shortcuts: the usage toggle closes it, the period shortcuts pick a period,
  // and the Limits, Cost and Tokens shortcuts bring their part of the page into view; Cost and
  // Tokens also pick what the chart shows.
  const onUsageKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      isCommandPaletteOpen() ||
      isModelPickerOpen()
    )
      return;
    const command = resolveUsageShortcut(event, keybindings);
    if (command === "usage.open") {
      event.preventDefault();
      event.stopPropagation();
      leaveUsage();
      return;
    }
    const metric = METRIC_OPTIONS.find((option) => option.command === command);
    const period = WINDOW_OPTIONS.find((option) => option.command === command);
    if (!metric && !period) return;
    event.preventDefault();
    event.stopPropagation();
    if (period) selectWindow(period.days);
    if (metric) {
      if (metric.value !== "limits") selectSpendMetric(metric.value);
      const section = metric.value === "limits" ? limitsRef.current : spendRef.current;
      section?.scrollIntoView({ block: "start" });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window capture keydown listener for the usage toggle, section and period shortcuts
  useEffect(() => {
    globalThis.window.addEventListener("keydown", onUsageKeyDown, true);
    return () => globalThis.window.removeEventListener("keydown", onUsageKeyDown, true);
  }, []);

  // Esc leaves for the thread, after every other scope: menus, dialogs and fields keep their Esc.
  const onEscape = useEffectEvent(leaveUsage);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the pane's Esc with the app's key dispatcher
  useEffect(
    () =>
      registerCommands(
        {},
        {
          observe: (event, consumed) => {
            if (consumed || event.repeat || event.isComposing || event.keyCode === 229) return;
            if (event.key !== "Escape") return;
            const target = event.target;
            const owns =
              target === document.body ||
              (target instanceof Element &&
                paneRef.current?.contains(target) === true &&
                target.closest(PANE_KEY_OWNER_SELECTOR) === null);
            if (!owns) return;
            event.preventDefault();
            onEscape();
          },
        },
      ),
    [],
  );

  const shortcutTitle = (option: (typeof WINDOW_OPTIONS)[number]) => {
    const shortcut = shortcutLabelForCommand(keybindings, option.command, {
      context: { usagePageOpen: true },
    });
    return shortcut ? gt`${{ label: m(option.label) }} (${{ shortcut }})` : m(option.label);
  };
  const windowOptionLabel = WINDOW_OPTIONS.find((option) => option.days === windowDays)?.label;
  const shownHourly = shownWindow.resolution === "hour";
  const periodKeys =
    shownHourly && shownWindow.sinceTime !== undefined && shownWindow.untilTime !== undefined
      ? enumerateHourStarts(shownWindow.sinceTime, shownWindow.untilTime)
      : enumerateDays(shownWindow.sinceDay, shownWindow.untilDay);
  const loadingState = usageLoadingState(selectedEnvironments, refreshing);
  const spendBusy =
    (shown !== null && shown.window !== window) ||
    loadingState.everyProvider ||
    loadingState.providers.size > 0;
  const sourceMessages = usageSourceMessages(
    selectedEnvironments.flatMap((environment) => environment.summary?.sources ?? []),
    m,
  );

  return (
    <div
      ref={paneRef}
      {...contentArea}
      tabIndex={-1}
      role="region"
      aria-label={gt`Usage`}
      // Keyboard guards that skip dialogs exempt this, because Usage owns its shortcuts.
      data-app-modal=""
      data-usage-pane=""
      className="absolute inset-0 z-40 flex min-h-0 flex-col bg-background text-foreground outline-none"
    >
      <WorkspacePageHeader electron={isElectron}>
        <h1 data-usage-title="">
          <T>Usage</T>
        </h1>
        <span className="min-w-0 flex-1" />
        <span data-usage-filter="">
          <UsageEnvironmentFilter
            environments={environments}
            selectedEnvironments={selectedEnvironments}
            selectedEnvironmentIds={selectedEnvironmentIds}
            onSelectionChange={setSelectedEnvironmentIds}
            refreshing={refreshing}
            isPartial={isPartial}
            duplicateSources={merged.duplicateSources}
            contractMismatches={merged.contractMismatches}
            onOpenModelPrices={() => setPriceDialog({})}
          />
        </span>
        <Select value={String(windowDays)} onValueChange={(value) => selectWindow(Number(value))}>
          <SelectTrigger
            aria-label={gt`Usage period`}
            size="compact"
            variant="ghost"
            className="w-auto min-w-0"
          >
            <SelectValue>{windowOptionLabel && m(windowOptionLabel)}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {WINDOW_OPTIONS.map((option) => (
              <SelectItem
                key={option.days}
                value={String(option.days)}
                title={shortcutTitle(option)}
              >
                {m(option.label)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={refreshAll}
              aria-label={gt`Refresh usage`}
              aria-busy={refreshing}
              disabled={refreshing}
            />
          }
          label={gt`Refresh usage`}
          side="bottom"
        >
          <RefreshIcon size="sm" refreshing={refreshing} />
        </SharedTooltipTrigger>
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt`Close usage`}
              data-usage-pane-close=""
              onClick={leaveUsage}
            />
          }
          label={gt`Close (Esc)`}
          side="bottom"
        >
          <XIcon />
        </SharedTooltipTrigger>
      </WorkspacePageHeader>
      <ScrollArea className="min-h-0 flex-1" observeContent>
        <div data-usage-column="">
          {accessPrompts.length > 0 ? (
            <UsageAccessQuestion prompts={accessPrompts} />
          ) : selectedEnvironments.length === 0 ? (
            <p data-usage-muted-line="">
              {environments.length === 0
                ? gt`No environment connected`
                : gt`No environment selected`}
            </p>
          ) : (
            <>
              <section ref={limitsRef} aria-label={gt`Limits`} data-usage-section="">
                {limitsLoading && limitPresentations.size > 0 ? (
                  <LimitsWhileLoading
                    presentations={limitPresentations}
                    now={limitsNow}
                    showChatGptSharing={showChatGptSharing}
                  />
                ) : (
                  <UsageMeters
                    presentations={limitPresentations}
                    now={limitsNow}
                    showChatGptSharing={showChatGptSharing}
                  />
                )}
              </section>
              <section ref={spendRef} aria-label={gt`Spend`} data-usage-section="">
                {sourceMessages.map((message) => (
                  <p key={message} data-usage-muted-line="">
                    {message}
                  </p>
                ))}
                {shown === null ? (
                  <p data-usage-muted-line="">
                    <T>Loading usage…</T>
                  </p>
                ) : !canReadDiagnostics ? (
                  selectedEnvironments.map((environment) => (
                    <p key={environment.environmentId} data-usage-muted-line="">
                      {selectedEnvironments.length > 1
                        ? gt`${{ environment: environment.label }}: ${{ error: environment.error }}`
                        : environment.error}
                    </p>
                  ))
                ) : (
                  <UsageSpend
                    merged={merged}
                    environments={shown.environments}
                    busy={spendBusy}
                    metric={spendMetric}
                    onMetricChange={selectSpendMetric}
                    periods={{
                      keys: periodKeys,
                      resolution: shownHourly ? "hour" : "day",
                      timeZone: shownWindow.timeZone,
                      hour12,
                      referenceTime: shownWindow.untilTime,
                    }}
                    onSetPrice={(model) => setPriceDialog({ model })}
                  />
                )}
              </section>
            </>
          )}
        </div>
      </ScrollArea>
      {priceDialog ? (
        <UsagePriceOverrides
          usage={environments}
          initialSelectedEnvironmentIds={selectedEnvironmentIds}
          initialModel={priceDialog.model}
          onOpenChange={(open) => {
            if (!open) setPriceDialog(null);
          }}
        />
      ) : null}
    </div>
  );
}

/** While the first limits read runs, meters already known show; with none, one loading line. */
function LimitsWhileLoading(props: Parameters<typeof UsageMeters>[0]) {
  const known = [...props.presentations.values()].some((presentation) =>
    (presentation.serverConfig?.providers ?? []).some(
      (provider) => provider.usageLimits !== undefined && provider.usageLimits.windows.length > 0,
    ),
  );
  return known ? (
    <UsageMeters {...props} />
  ) : (
    <p data-usage-muted-line="">
      <T>Loading limits…</T>
    </p>
  );
}

// Layers inside the pane that own their keys.
const PANE_KEY_OWNER_SELECTOR =
  '[role="dialog"]:not([data-app-modal]), [role="alertdialog"], [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal]), [role="menu"], [role="listbox"]:not([data-usage-charts]), [data-popup-open][aria-expanded="true"], [data-context-menu="true"], [data-keybinding-capture]';

function UsageCoverageNotice({
  environments,
  duplicateSources,
  contractMismatches,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly duplicateSources: readonly string[];
  readonly contractMismatches: MergedUsage["contractMismatches"];
}) {
  const gt = useGT();
  const m = useMessages();
  const failed = environments.filter((environment) => environment.error !== null);
  const mismatchByEnvironment = new Map(
    contractMismatches.map((mismatch) => [mismatch.environmentId, mismatch]),
  );
  const incompatible = environments.flatMap((environment) => {
    const mismatch = mismatchByEnvironment.get(environment.environmentId);
    return mismatch === undefined ? [] : [{ environment, mismatch }];
  });
  if (failed.length === 0 && incompatible.length === 0 && duplicateSources.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1 border-t border-border px-2 py-2 text-xs text-muted-foreground">
      {failed.map((environment) => (
        <span key={environment.label}>
          {gt`${{ environment: environment.label }}: ${{ error: environment.error }}`}
        </span>
      ))}
      {incompatible.map(({ environment, mismatch }) => (
        <span key={environment.environmentId}>
          {formatUsageContractMismatch(environment.label, mismatch, m)}
        </span>
      ))}
      {duplicateSources.length > 0 ? (
        <span>
          {gt`Counted once across environments sharing a transcript directory: ${{ sources: duplicateSources.join(", ") }}`}
        </span>
      ) : null}
    </div>
  );
}

function UsageEnvironmentFilter({
  environments,
  selectedEnvironments,
  selectedEnvironmentIds,
  onSelectionChange,
  refreshing,
  isPartial,
  duplicateSources,
  contractMismatches,
  onOpenModelPrices,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly selectedEnvironments: readonly EnvironmentUsageStatus[];
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly onSelectionChange: (ids: ReadonlySet<EnvironmentId> | null) => void;
  readonly refreshing: boolean;
  readonly isPartial: boolean;
  readonly duplicateSources: readonly string[];
  readonly contractMismatches: MergedUsage["contractMismatches"];
  readonly onOpenModelPrices: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [menuOpen, setMenuOpen] = useState(false);
  const setEnvironmentPinned = useSetEnvironmentPinned();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const pinShortcutLabel = shortcutLabelForCommand(keybindings, "thread.pin");
  const orderedEnvironments = useOrderWhileOpen(
    environments,
    (environment) => environment.environmentId,
    menuOpen,
  );
  const allSelected = selectedEnvironmentIds === null;
  const label = allSelected
    ? gt`All environments`
    : selectedEnvironments.length === 1
      ? selectedEnvironments[0]!.label
      : gt`${plural(
          { count: selectedEnvironments.length },
          {
            one: part`${{ count: selectedEnvironments.length }} environments`,
            other: part`${{ count: selectedEnvironments.length }} environments`,
          },
        )}`;
  const hasIssue =
    selectedEnvironments.some((environment) => environment.error !== null) ||
    contractMismatches.length > 0;

  return (
    <Menu open={menuOpen} onOpenChange={setMenuOpen}>
      <MenuTrigger render={<Button size="sm" variant="ghost-muted" className="min-w-0 shrink" />}>
        <span className="min-w-0 truncate">{label}</span>
        {hasIssue ? (
          <CircleAlertIcon
            className="size-3.5 shrink-0 text-warning-foreground"
            aria-label={gt`Some environments could not report usage`}
          />
        ) : (
          <ChevronDownIcon className="size-3.5 shrink-0" aria-hidden />
        )}
      </MenuTrigger>
      <MenuPopup
        align="end"
        onKeyDown={(event) =>
          handleHighlightedPinKeyDown(
            event,
            keybindings,
            orderedEnvironments,
            (environment) => environment.environmentId,
            (environment) => setEnvironmentPinned(environment.environmentId, !environment.pinned),
          )
        }
      >
        <MenuCheckboxItem
          checked={allSelected}
          closeOnClick={false}
          onCheckedChange={(checked) => onSelectionChange(checked ? null : new Set())}
        >
          <T>All environments</T>
        </MenuCheckboxItem>
        <MenuSeparator />
        {orderedEnvironments.map((environment, index) => {
          const checked =
            selectedEnvironmentIds === null ||
            selectedEnvironmentIds.has(environment.environmentId);
          const progress = usageEnvironmentProgress(environment, refreshing);
          const status =
            environment.error !== null
              ? gt`Unavailable`
              : environment.summary !== null &&
                  !isCompatibleUsageContractVersion(
                    environment.summary.contractVersion,
                    USAGE_CONTRACT_VERSION,
                  )
                ? gt`Update required`
                : !environment.isConnected
                  ? gt`Connecting…`
                  : progress.phase === "loading"
                    ? gt`Scanning…`
                    : progress.phase === "stale"
                      ? gt`Refreshing…`
                      : progress.phase === "partway"
                        ? updatingProvidersLabel(progress.providers, providerLabel, m)
                        : gt({ context: "environment usage status" })`Ready`;
          const showPinnedBreak = isPinnedSectionBoundary(
            orderedEnvironments,
            index,
            (candidate) => candidate.pinned,
          );
          return (
            <Fragment key={environment.environmentId}>
              {showPinnedBreak ? <MenuSeparator /> : null}
              <MenuCheckboxItem
                data-pin-item-id={environment.environmentId}
                checked={checked}
                closeOnClick={false}
                onCheckedChange={(nextChecked) => {
                  const next = new Set(selectedEnvironments.map((entry) => entry.environmentId));
                  if (nextChecked) next.add(environment.environmentId);
                  else next.delete(environment.environmentId);
                  onSelectionChange(next.size === environments.length ? null : next);
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{environment.label}</span>
                  <span
                    className={cn(
                      "shrink-0 text-xs text-muted-foreground",
                      environment.error !== null && "text-destructive",
                    )}
                  >
                    {status}
                  </span>
                  <ProjectPinButton
                    name={environment.label}
                    pinned={environment.pinned}
                    shortcutLabel={pinShortcutLabel}
                    onToggle={() =>
                      setEnvironmentPinned(environment.environmentId, !environment.pinned)
                    }
                  />
                </span>
              </MenuCheckboxItem>
            </Fragment>
          );
        })}
        {environments.length === 0 ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            <T>No environments connected.</T>
          </p>
        ) : null}
        {isPartial ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            <T>Totals are partial while selected environments scan.</T>
          </p>
        ) : null}
        <UsageCoverageNotice
          environments={selectedEnvironments}
          duplicateSources={duplicateSources}
          contractMismatches={contractMismatches}
        />
        <MenuSeparator />
        <MenuItem onClick={onOpenModelPrices}>
          <SlidersHorizontalIcon aria-hidden />
          <T>Edit prices</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
