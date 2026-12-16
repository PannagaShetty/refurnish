import "./UsagePane.css";

import { useAtomValue } from "@effect/atom-react";
import type { ProviderDriverKind, UsageProviderKind } from "@t3tools/contracts";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { usageLoadingState } from "@t3tools/client-runtime/state/usage-progress";
import { usageSourceMessages, formatUsageContractMismatch } from "@t3tools/shared/usageFormatCopy";
import { formatPercent, formatTokens, formatUsd, makeWindow } from "@t3tools/shared/usageFormat";
import { CHATGPT_USAGE_URL, usesChatGptSharing } from "@t3tools/shared/usageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  formatDuration,
  resetCreditChoices,
} from "@t3tools/shared/usageLimitsCopy";
import { isModelCostUnknown, type MergedUsage, type ModelTotals } from "@t3tools/shared/usageMerge";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Cause from "effect/Cause";
import { T, useGT, useLocale, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";

import { ChevronDownIcon, ExternalLinkIcon, GaugeIcon, XIcon } from "~/classicIcons";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { getCommandPaletteOpener } from "../../commandPaletteStore";
import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { isElectron } from "../../env";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { ensureLocalApi } from "../../localApi";
import { requestWorkspaceContentFocus, workspaceAreaProps } from "../../lib/workspaceFocus";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { registerCommands } from "../../shortcuts/dispatcher";
import { primaryServerKeybindingsAtom, serverEnvironment } from "../../state/server";
import { environmentPresentations } from "../../state/presentation";
import { useUsage, type EnvironmentUsageStatus } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { ChatGptUsageButton } from "../settings/ChatGptUsageButton";
import { providerClients } from "../settings/providerDriverMeta";
import { useCloseAppModal } from "../sidebar/mainAppLocation";
import { Button } from "../ui/button";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "../ui/menu";
import { closeOpenPopups } from "../ui/open-popups";
import { ScrollArea } from "../ui/scroll-area";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { UsageAccessQuestion, type UsageAccessPrompt } from "./UsageAccessDialog";
import { ResetCreditDialog, useResetCredit } from "./UsageLimits";
import { UsagePriceOverrides } from "./UsagePriceOverrides";
import {
  busiestDay,
  collectLimitRows,
  costAnswer,
  isOut,
  limitRowName,
  limitsAnswer,
  modelsByCost,
  modelsByTokens,
  tokensAnswer,
  type LimitRow,
  type LimitRowWindow,
  type LimitsEmptyReason,
  type UsageAnswer,
  type UsageDataState,
} from "./usageAnswers";
import { limitTone } from "../chat/ThreadDetailsUsage.logic";
import {
  METRIC_OPTIONS,
  WINDOW_OPTIONS,
  resolveUsageShortcut,
  type UsageMetric,
} from "./usageShortcuts";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
  type UsagePagePreferences,
} from "./usagePagePreferences";

// The header lists the three questions in this order.
const VIEW_ORDER: readonly UsageMetric[] = ["limits", "cost", "tokens"];
// The provider filter is gone from the page, so a filter saved by the old page must not hide data.
const NO_HIDDEN_PROVIDERS: ReadonlySet<UsageProviderKind> = new Set();

function isUsageWindowDays(value: number): value is UsagePagePreferences["windowDays"] {
  return WINDOW_OPTIONS.some((option) => option.days === value);
}

function providerLabel(driver: ProviderDriverKind) {
  return providerClients.get(driver)?.label ?? String(driver);
}

/**
 * Usage is a pane over the thread it opened from, like Settings: one question at a time
 * (Limits, Cost, Tokens), each answered in its first line. The view is in the URL; a bare
 * `/usage` opens the last view read, which the "open usage on limits" entry points set.
 */
export function UsagePage() {
  const gt = useGT();
  const navigate = useNavigate();
  const closeUsage = useCloseAppModal();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const search = useSearch({ from: "/_chat/usage" });
  const [preferences, setPreferences] = useState(readUsagePagePreferences);
  const view: UsageMetric = search.view ?? preferences.metric;
  const paneRef = useRef<HTMLDivElement>(null);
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
  const [priceDialog, setPriceDialog] = useState<{ readonly model?: string } | null>(null);

  const usage = useUsage(windowSelection.window, null, NO_HIDDEN_PROVIDERS);
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });

  const updatePreferences = (patch: Partial<UsagePagePreferences>) => {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    saveUsagePagePreferences(next);
  };
  const selectView = (next: UsageMetric) => {
    updatePreferences({ metric: next });
    void navigate({ to: "/usage", search: { view: next }, replace: true });
  };
  const selectWindow = (days: number) => {
    if (!isUsageWindowDays(days)) return;
    updatePreferences({ windowDays: days });
    setWindowSelection({ days, window: makeWindow(days, undefined, days === 1 ? "hour" : "day") });
  };

  const refreshLimits = (automatic = false) =>
    // Settled so a failed refresh still ends the spinner.
    settlePromise(() =>
      Promise.all(
        Array.from(presentations, ([environmentId, presentation]) => {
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
      if (!AsyncResult.isSuccess(result)) throw Cause.squash(result.cause);
    });

  const refreshView = () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    let work: Promise<unknown>;
    if (view === "limits") {
      work = refreshLimits();
    } else {
      const { days, window } = windowSelection;
      const next = makeWindow(days, undefined, days === 1 ? "hour" : "day");
      if (
        next.sinceDay !== window.sinceDay ||
        next.untilDay !== window.untilDay ||
        next.sinceTime !== window.sinceTime ||
        next.untilTime !== window.untilTime
      ) {
        setWindowSelection({ days, window: next });
      }
      work = usage.refresh(next);
    }
    void work
      .catch(() => {})
      .finally(() => {
        refreshingRef.current = false;
        setRefreshing(false);
      });
  };

  // Limits refresh themselves once on open and whenever a machine connects.
  const connectedLimitsEnvironments = environmentIdsKey(
    [...presentations]
      .filter(
        ([, presentation]) =>
          presentation.connection.phase === "connected" && presentation.serverConfig !== null,
      )
      .map(([environmentId]) => environmentId),
  );
  // Until the first refresh for these machines settles, an empty Limits view is still loading.
  const [settledLimitsKey, setSettledLimitsKey] = useState<string | null>(null);
  const limitsLoading =
    connectedLimitsEnvironments !== "" && settledLimitsKey !== connectedLimitsEnvironments;
  const autoRefreshLimits = useEffectEvent((key: string) => {
    void refreshLimits(true)
      .catch(() => {})
      .finally(() => setSettledLimitsKey(key));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes provider limits from the server when the Limits view opens or the connected machines change
  useEffect(() => {
    if (view === "limits" && connectedLimitsEnvironments) {
      autoRefreshLimits(connectedLimitsEnvironments);
    }
  }, [view, connectedLimitsEnvironments]);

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

  // The page's own shortcuts: the usage toggle closes it, the metric and period shortcuts switch.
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
    if (metric) selectView(metric.value);
    if (period && view !== "limits") selectWindow(period.days);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window capture keydown listener for the usage toggle, metric and period shortcuts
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

  const windowOption = WINDOW_OPTIONS.find((option) => option.days === windowSelection.days);
  const m = useMessages();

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
        <h1 className="sr-only">
          <T>Usage</T>
        </h1>
        <nav aria-label={gt`Usage views`} data-usage-views="">
          {VIEW_ORDER.map((value) => {
            const option = METRIC_OPTIONS.find((entry) => entry.value === value)!;
            return (
              <Link
                key={value}
                to="/usage"
                search={{ view: value }}
                replace
                aria-current={view === value ? "page" : undefined}
                onClick={() => updatePreferences({ metric: value })}
              >
                {m(option.label)}
              </Link>
            );
          })}
        </nav>
        <span className="min-w-0 flex-1" />
        {view === "limits" ? null : (
          <Menu>
            <MenuTrigger data-usage-period="" aria-label={gt`Usage period`}>
              {windowOption ? m(windowOption.label) : null}
              <ChevronDownIcon aria-hidden />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuRadioGroup
                value={String(windowSelection.days)}
                onValueChange={(value) => selectWindow(Number(value))}
              >
                {WINDOW_OPTIONS.map((option) => (
                  <MenuRadioItem key={option.days} value={String(option.days)} closeOnClick>
                    <span className="flex items-center gap-2">
                      <span className="flex-1">{m(option.label)}</span>
                      <MenuRadioItemIndicator />
                    </span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuPopup>
          </Menu>
        )}
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={refreshView}
              aria-label={view === "limits" ? gt`Refresh limits` : gt`Refresh usage`}
              aria-busy={refreshing}
              disabled={refreshing}
            />
          }
          label={view === "limits" ? gt`Refresh limits` : gt`Refresh usage`}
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
          {view === "limits" ? (
            <LimitsView loading={limitsLoading || (refreshing && view === "limits")} />
          ) : (
            <SpendView
              metric={view}
              days={windowSelection.days}
              usage={usage}
              refreshing={refreshing}
              onEditPrices={(model) => setPriceDialog(model ? { model } : {})}
            />
          )}
        </div>
      </ScrollArea>
      {priceDialog ? (
        <UsagePriceOverrides
          usage={usage.environments}
          initialSelectedEnvironmentIds={null}
          initialModel={priceDialog.model}
          onOpenChange={(open) => {
            if (!open) setPriceDialog(null);
          }}
        />
      ) : null}
    </div>
  );
}

// Layers inside the pane that own their keys.
const PANE_KEY_OWNER_SELECTOR =
  '[role="dialog"]:not([data-app-modal]), [role="alertdialog"], [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal]), [role="menu"], [role="listbox"], [data-popup-open], [data-context-menu="true"], [data-keybinding-capture]';

function Answer({
  answer,
  busy = false,
}: {
  readonly answer: UsageAnswer;
  readonly busy?: boolean;
}) {
  return (
    <div data-usage-answer="" aria-live="polite" aria-busy={busy || undefined}>
      <p data-usage-answer-line="">{answer.line}</p>
      {answer.detail ? <p data-usage-answer-detail="">{answer.detail}</p> : null}
    </div>
  );
}

function LimitsView({ loading }: { readonly loading: boolean }) {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const locale = useLocale();
  const m = useMessages();
  const gt = useGT();
  const rows = collectLimitRows(presentations, now, showUsed, providerLabel);
  const notices = collectLimitNotices(presentations, m);
  const externalLinks = collectExternalUsageLinks(presentations, m);
  const answer = limitsAnswer(
    rows.length > 0
      ? { rows }
      : { empty: limitsEmptyReason(presentations, loading, notices, externalLinks) },
    { now, showUsed, locale, resolve: m },
  );
  const expandable = rows.some((row) => row.windows.length > 1 || hasCredits(row));
  return (
    <>
      <Answer answer={answer} busy={loading} />
      {rows.length > 0 ? (
        <ul data-usage-rows="" aria-label={gt`Accounts`}>
          {rows.map((row) => (
            <LimitRowItem key={row.key} row={row} now={now} />
          ))}
        </ul>
      ) : null}
      {externalLinks.length > 0 ? (
        <ul data-usage-rows="" aria-label={gt`Limits read elsewhere`}>
          {externalLinks.map((link) => (
            <li key={`${link.driver}:${link.url}`} data-usage-external="">
              <span data-usage-line-static="">
                <ProviderInstanceIcon
                  driverKind={link.driver}
                  displayName={providerLabel(link.driver)}
                  iconClassName="size-4"
                />
                <span data-usage-name="">
                  <span>{link.label}</span>
                  <small>
                    {link.url === CHATGPT_USAGE_URL
                      ? gt`T3 Code cannot show limits for ChatGPT connections. View your usage in ChatGPT, or use a Codex CLI subscription login to see limits here.`
                      : (link.message ?? link.accounts.join(", "))}
                  </small>
                </span>
              </span>
              <button
                type="button"
                data-usage-pill=""
                onClick={() => void ensureLocalApi().shell.openExternal(link.url)}
              >
                <T>Manage usage</T>
                <ExternalLinkIcon aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {notices.length > 0 ? (
        <div data-usage-notes="">
          {notices.map((notice) => (
            <p key={notice}>{notice}</p>
          ))}
        </div>
      ) : null}
      {rows.length > 1 || expandable ? (
        <p data-usage-footnote="">
          {expandable ? (
            <T>Most left first. Click an account for all of its limits.</T>
          ) : (
            <T>Most left first.</T>
          )}
        </p>
      ) : null}
    </>
  );
}

function limitsEmptyReason(
  presentations: ReturnType<typeof useLimitsPresentations>,
  loading: boolean,
  notices: readonly string[],
  externalLinks: readonly unknown[],
): LimitsEmptyReason {
  const all = [...presentations.values()];
  const connected = all.filter(
    (presentation) =>
      presentation.connection.phase === "connected" && presentation.serverConfig !== null,
  );
  const connecting = all.some(
    (presentation) =>
      presentation.connection.phase === "connecting" ||
      presentation.connection.phase === "reconnecting" ||
      (presentation.connection.phase === "connected" && presentation.serverConfig === null),
  );
  if (connected.length === 0) return connecting ? "loading" : "disconnected";
  if (loading) return "loading";
  const providers = connected.flatMap((presentation) => presentation.serverConfig?.providers ?? []);
  if (providers.some((provider) => provider.enabled && provider.usageLimits?.needsUsageAccess)) {
    return "needsAccess";
  }
  if (externalLinks.length > 0) return "external";
  if (notices.length > 0) return "unreadable";
  if (
    providers.some((provider) => provider.enabled && provider.auth.status === "unauthenticated")
  ) {
    return "signedOut";
  }
  return "none";
}

// Names the presentations type without exporting it from the state module.
function useLimitsPresentations() {
  return useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
}

function hasCredits(row: LimitRow) {
  return Boolean(row.account?.redeem && (row.account.limits.resetCredits?.availableCount ?? 0) > 0);
}

function LimitRowItem({ row, now }: { readonly row: LimitRow; readonly now: number }) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const canOpen = row.windows.length > 1 || hasCredits(row);
  const credit = row.account?.redeem && hasCredits(row) ? row.account : null;
  return (
    <li data-usage-limit-row="" data-open={open || undefined}>
      <div data-usage-limit-head="">
        <LimitLine
          row={row}
          window={row.headline}
          now={now}
          {...(canOpen
            ? { expanded: open, controls: detailId, onToggle: () => setOpen((value) => !value) }
            : {})}
        />
        {credit && isOut(row) && !open ? (
          <CreditActions account={credit} now={now} compact />
        ) : null}
      </div>
      {open ? (
        <div id={detailId} data-usage-limit-detail="">
          {row.windows.map((window) => (
            <LimitLine key={window.key} row={row} window={window} now={now} sub />
          ))}
          {credit ? <CreditActions account={credit} now={now} /> : null}
        </div>
      ) : null}
    </li>
  );
}

function LimitLine({
  row,
  window,
  now,
  sub = false,
  expanded,
  controls,
  onToggle,
}: {
  readonly row: LimitRow;
  readonly window: LimitRowWindow;
  readonly now: number;
  readonly sub?: boolean;
  readonly expanded?: boolean;
  readonly controls?: string;
  readonly onToggle?: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const { reading } = window;
  const tone = limitTone(reading.left, false);
  const reset =
    window.resetsAt !== null && window.resetsAt > now
      ? formatDuration(window.resetsAt - now, m)
      : null;
  const value = showUsed
    ? gt`${{ used: reading.displayed }}% used`
    : gt`${{ left: reading.displayed }}% left`;
  const body: ReactNode = (
    <>
      {sub ? null : row.driver ? (
        <ProviderInstanceIcon
          driverKind={row.driver}
          displayName={providerLabel(row.driver)}
          accentColor={row.accentColor}
          iconClassName="size-4"
        />
      ) : (
        <GaugeIcon aria-hidden data-usage-icon="" />
      )}
      <span data-usage-name="">
        {sub ? window.label : row.name}
        {!sub && row.tag ? <span data-usage-tag="">{row.tag}</span> : null}
      </span>
      <span aria-hidden data-usage-bar="" data-tone={tone ?? undefined}>
        {reading.left > 0 ? <i style={{ width: `${reading.left}%` }} /> : null}
      </span>
      <span data-usage-value="" data-tone={tone ?? undefined}>
        <span aria-hidden>{reading.displayed}%</span>
        <span className="sr-only">{value}</span>
      </span>
      <span data-usage-reset="">
        {reset ? (
          <>
            <span className="sr-only">{gt`resets in`} </span>
            {reset}
          </>
        ) : null}
      </span>
    </>
  );
  if (onToggle) {
    return (
      <button
        type="button"
        data-usage-line=""
        aria-expanded={expanded}
        aria-controls={controls}
        aria-label={`${limitRowName(row)}, ${value}${reset ? `, ${gt`resets in ${{ reset }}`}` : ""}`}
        onClick={onToggle}
      >
        {body}
      </button>
    );
  }
  return (
    <div data-usage-line-static="" data-sub={sub || undefined}>
      {body}
    </div>
  );
}

/** The existing reset credit actions, on the row: "Use credit" asks before it spends one. */
function CreditActions({
  account,
  now,
  compact = false,
}: {
  readonly account: NonNullable<LimitRow["account"]>;
  readonly now: number;
  readonly compact?: boolean;
}) {
  const redeemAt = account.redeem!;
  const credits = account.limits.resetCredits!;
  const redeem = useResetCredit(redeemAt.environmentId);
  const gt = useGT();
  const m = useMessages();
  const choices = resetCreditChoices(credits, redeemAt.input, now, true, m);
  const first = choices.find((choice) => choice.availableCount > 0);
  return (
    <>
      {compact ? (
        first ? (
          <button
            type="button"
            data-usage-pill=""
            disabled={redeem.busy || !redeem.canManageProviders}
            onClick={() => redeem.confirm(first)}
          >
            {redeem.busy ? gt`Using…` : gt`Use credit`}
            <span data-usage-pill-count="">{credits.availableCount}</span>
          </button>
        ) : null
      ) : (
        <div data-usage-credits="">
          {choices.map((choice) => (
            <span key={choice.key}>
              <span>{choice.summary}</span>
              {choice.availableCount > 0 ? (
                <button
                  type="button"
                  data-usage-pill=""
                  disabled={redeem.busy || !redeem.canManageProviders}
                  onClick={() => redeem.confirm(choice)}
                >
                  {redeem.busy ? gt`Using…` : choice.actionLabel}
                </button>
              ) : null}
            </span>
          ))}
        </div>
      )}
      {redeem.status ? (
        <p role="status" data-usage-credit-status="">
          {redeem.status}
        </p>
      ) : null}
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
    </>
  );
}

function SpendView({
  metric,
  days,
  usage,
  refreshing,
  onEditPrices,
}: {
  readonly metric: "cost" | "tokens";
  readonly days: number;
  readonly usage: ReturnType<typeof useUsage>;
  readonly refreshing: boolean;
  readonly onEditPrices: (model?: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const presentationsWithProviders = useLimitsPresentations();
  const { environments, selectedEnvironments, shown, isPartial } = usage;
  const accessPrompts: UsageAccessPrompt[] = selectedEnvironments.flatMap((environment) =>
    environment.accessRequests.map((request) => ({
      environmentId: environment.environmentId,
      environmentLabel: environment.label,
      instanceId: request.instanceId,
      driver: request.driver,
    })),
  );
  const canRead = selectedEnvironments.some((environment) => environment.canReadDiagnostics);
  const merged = shown?.merged ?? usage.merged;
  const state: UsageDataState =
    accessPrompts.length > 0
      ? { kind: "needsAccess" }
      : environments.length === 0
        ? { kind: "disconnected" }
        : !canRead
          ? {
              kind: "unavailable",
              reason: selectedEnvironments.find((environment) => environment.error)?.error ?? null,
            }
          : shown === null
            ? { kind: "loading" }
            : { kind: "ready", merged };
  const answer =
    metric === "cost"
      ? costAnswer(state, days, { locale, resolve: m })
      : tokensAnswer(state, days, { locale, resolve: m });
  const stillCounting =
    state.kind === "ready" &&
    (isPartial || usageLoadingState(selectedEnvironments, refreshing).everyProvider);
  const busy = state.kind === "loading" || stillCounting || refreshing;
  const showChatGptSharing = [...presentationsWithProviders].some(([, presentation]) =>
    (presentation.serverConfig?.providers ?? []).some(usesChatGptSharing),
  );

  return (
    <>
      <Answer answer={answer} busy={busy} />
      {accessPrompts.length > 0 ? <UsageAccessQuestion prompts={accessPrompts} /> : null}
      {state.kind === "ready" ? (
        <ModelRows merged={merged} metric={metric} busy={busy} onEditPrices={onEditPrices} />
      ) : null}
      {state.kind === "ready" ? (
        <SpendNotes
          merged={merged}
          metric={metric}
          environments={selectedEnvironments}
          stillCounting={stillCounting}
          showChatGptSharing={showChatGptSharing}
          onEditPrices={() => onEditPrices()}
        />
      ) : state.kind === "unavailable" && selectedEnvironments.length > 1 ? (
        <div data-usage-notes="">
          {selectedEnvironments.map((environment) =>
            environment.error ? (
              <p key={environment.environmentId}>
                {gt`${{ environment: environment.label }}: ${{ error: environment.error }}`}
              </p>
            ) : null,
          )}
        </div>
      ) : null}
    </>
  );
}

function ModelRows({
  merged,
  metric,
  busy,
  onEditPrices,
}: {
  readonly merged: MergedUsage;
  readonly metric: "cost" | "tokens";
  readonly busy: boolean;
  readonly onEditPrices: (model?: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const models: readonly ModelTotals[] =
    metric === "cost"
      ? [
          ...modelsByCost(merged.models),
          // Unpriced models still ran; they list last with a way to price them.
          ...merged.models.filter((model) => isModelCostUnknown(model) && model.totalTokens > 0),
        ]
      : modelsByTokens(merged.models);
  if (models.length === 0) return null;
  return (
    <ul
      data-usage-rows=""
      data-busy={busy || undefined}
      aria-label={metric === "cost" ? gt`Cost by model` : gt`Tokens by model`}
    >
      {models.map((model) => {
        const unpriced = metric === "cost" && isModelCostUnknown(model);
        const share =
          metric === "cost"
            ? merged.costUsd > 0 && !unpriced
              ? model.costUsd / merged.costUsd
              : null
            : merged.totalTokens > 0
              ? model.totalTokens / merged.totalTokens
              : null;
        return (
          <li key={`${model.provider}:${model.model}`} data-usage-model-row="">
            <span data-usage-name="">{model.model}</span>
            {unpriced ? (
              <button
                type="button"
                data-usage-unpriced=""
                onClick={() => onEditPrices(model.model)}
              >
                <T>Set price</T>
              </button>
            ) : (
              <span data-usage-amount="">
                {metric === "cost"
                  ? formatUsd(model.costUsd, locale)
                  : formatTokens(model.totalTokens, locale)}
              </span>
            )}
            <span data-usage-share="">{share === null ? "" : formatPercent(share, 0, locale)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function SpendNotes({
  merged,
  metric,
  environments,
  stillCounting,
  showChatGptSharing,
  onEditPrices,
}: {
  readonly merged: MergedUsage;
  readonly metric: "cost" | "tokens";
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly stillCounting: boolean;
  readonly showChatGptSharing: boolean;
  readonly onEditPrices: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const busiest = busiestDay(merged, metric, { locale, resolve: m });
  const sourceMessages = usageSourceMessages(
    environments.flatMap((environment) => environment.summary?.sources ?? []),
    m,
  );
  const failed = environments.filter((environment) => environment.error !== null);
  const mismatches = new Map(
    merged.contractMismatches.map((mismatch) => [mismatch.environmentId, mismatch]),
  );
  const unpriced = merged.costQuality.unpricedShare;
  return (
    <div data-usage-notes="">
      {stillCounting ? (
        <p>
          <T>Some machines are still counting, so this may go up.</T>
        </p>
      ) : null}
      {busiest ? <p>{busiest}</p> : null}
      {metric === "cost" && merged.records > 0 ? (
        <p>
          {unpriced > 0
            ? gt`An estimate from API prices. ${{ share: formatPercent(unpriced, 0, locale) }} of records have no price.`
            : gt`An estimate from API prices.`}{" "}
          <button type="button" data-usage-inline="" onClick={onEditPrices}>
            <T>Edit prices</T>
          </button>
        </p>
      ) : null}
      {showChatGptSharing ? (
        <p data-usage-note-action="">
          <T>ChatGPT shared usage</T>
          <ChatGptUsageButton size="xs" />
        </p>
      ) : null}
      {failed.map((environment) => (
        <p key={environment.environmentId}>
          {gt`${{ environment: environment.label }}: ${{ error: environment.error }}`}
        </p>
      ))}
      {environments.flatMap((environment) => {
        const mismatch = mismatches.get(environment.environmentId);
        return mismatch
          ? [
              <p key={environment.environmentId}>
                {formatUsageContractMismatch(environment.label, mismatch, m)}
              </p>,
            ]
          : [];
      })}
      {merged.duplicateSources.length > 0 ? (
        <p>
          {gt`Counted once across machines sharing a transcript directory: ${{ sources: merged.duplicateSources.join(", ") }}`}
        </p>
      ) : null}
      {sourceMessages.map((message) => (
        <p key={message}>{message}</p>
      ))}
    </div>
  );
}
