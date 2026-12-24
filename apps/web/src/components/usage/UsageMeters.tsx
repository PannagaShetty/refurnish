import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import {
  CHATGPT_USAGE_URL,
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  paceRemainingPercent,
  remainingPercent,
  sortUsageWindows,
  usageLimitDisplayPercent,
  type LimitAccount,
  type LimitPool,
  type LimitPoolWindow,
  type LimitPresentations,
  type ResetCreditChoice,
} from "@t3tools/shared/usageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  cursorUsageWindowDetails,
  formatDuration,
  formatResetsIn,
  resetCreditChoices,
} from "@t3tools/shared/usageLimitsCopy";
import * as Schema from "effect/Schema";
import { T, useGT, useMessages } from "gt-react";
import {
  createContext,
  use,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type RefObject,
} from "react";

import { ExternalLinkIcon, RotateCcwIcon } from "~/classicIcons";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { observeResize } from "../../lib/observeResize";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ensureLocalApi } from "../../localApi";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { limitReading, limitResetsAt } from "../chat/ThreadDetailsUsage.logic";
import { ChatGptUsageButton } from "../settings/ChatGptUsageButton";
import { providerClients } from "../settings/providerDriverMeta";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { Button } from "../ui/button";
import { Menu, MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuPopup } from "../ui/menu";
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ResetCreditDialog, useResetCredit } from "./UsageLimits";
import {
  accountTag,
  meterRows,
  meterSegments,
  paceTickPercent,
  type MeterRow,
  type MeterSegment,
} from "./meterReadings";

// A segment narrower than this drops its inline tag and percent; the card still has them.
const SEGMENT_LABEL_MIN_WIDTH = 72;
const SEGMENT_GAP = 3;

// The limits kept in view under a provider's meter, picked in its context menu.
const SHOWN_LIMITS_KEY = "classic:usage:shown-limits";
const ShownLimits = Schema.Array(Schema.String);
const NO_SHOWN_LIMITS: readonly string[] = [];

type ExternalUsageLink = ReturnType<typeof collectExternalUsageLinks>[number];

interface SegmentPayload {
  readonly segment: MeterSegment;
  readonly pool: LimitPoolWindow;
  readonly redeem: ReturnType<typeof useResetCredit> | null;
}

const SegmentCardContext = createContext<ReturnType<
  typeof PopoverCreateHandle<SegmentPayload>
> | null>(null);

function driverLabel(driver: LimitAccount["driver"]) {
  return providerClients.get(driver)?.label ?? String(driver);
}

/**
 * Limits as meters: one row per provider, however many accounts it has. The meter is the
 * provider's pooled reading of its binding window; its segments are the accounts.
 */
export function UsageMeters({
  presentations,
  now,
  showChatGptSharing = false,
}: {
  readonly presentations: LimitPresentations;
  readonly now: number;
  readonly showChatGptSharing?: boolean;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [cardHandle] = useState(() => PopoverCreateHandle<SegmentPayload>());
  const cardActions = useRef<PopoverPrimitive.Root.Actions | null>(null);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const rows = meterRows(pools, now, showUsed);
  const quotaSources = collectHttpQuotaSources(presentations);
  const notices = collectLimitNotices(presentations, m);
  const links = collectExternalUsageLinks(presentations, m);
  const unplacedLinks = links.filter((link) => !rows.some((row) => row.key === link.driver));
  const chatGptOnCodexRow = showChatGptSharing && rows.some((row) => row.key === "codex");

  if (rows.length === 0 && quotaSources.length === 0 && links.length === 0) {
    return (
      <div data-usage-meters="">
        {notices.length > 0 ? (
          notices.map((notice) => (
            <p key={notice} data-usage-muted-line="">
              {notice}
            </p>
          ))
        ) : (
          <p data-usage-muted-line="">
            <T>No limits reported</T>
          </p>
        )}
        {showChatGptSharing ? <ChatGptSharingLine /> : null}
      </div>
    );
  }

  return (
    <div data-usage-meters="">
      <SegmentCardContext value={cardHandle}>
        {rows.map((row, index) => (
          <MeterRowView
            key={row.key}
            row={row}
            now={now}
            index={index}
            open={expanded === row.key}
            onToggle={() => setExpanded((current) => (current === row.key ? null : row.key))}
            links={links.filter((link) => link.driver === row.key)}
            showChatGptSharing={chatGptOnCodexRow && row.key === "codex"}
          />
        ))}
      </SegmentCardContext>
      <Popover handle={cardHandle} actionsRef={cardActions}>
        {({ payload }) =>
          payload ? (
            <ActiveSegmentCard
              handle={cardHandle}
              actions={cardActions}
              payload={payload}
              pools={pools}
              now={now}
            />
          ) : null
        }
      </Popover>
      {quotaSources.flatMap((source) =>
        (source.quotaAccounts ?? []).flatMap((account) =>
          account.windows.map((window) => {
            const left = remainingPercent(window);
            const reading = limitReading(window, now, showUsed);
            const resetsIn = formatResetsIn(window, now, m, "in");
            return (
              <div key={`${source.key}:${account.id}:${window.id}`} data-usage-quota-line="">
                <span data-usage-quota-name="">
                  {`${source.label} · ${account.label} · ${window.label}`}
                </span>
                <span data-usage-tone={reading.tone ?? undefined}>
                  {showUsed
                    ? gt`${{ used: usageLimitDisplayPercent(left, true) }}% used`
                    : gt`${{ remaining: left }}% left`}
                </span>
                {resetsIn ? <span data-usage-muted="">{resetsIn}</span> : null}
              </div>
            );
          }),
        ),
      )}
      {unplacedLinks.map((link) => (
        <div key={`${link.driver}:${link.url}`} data-usage-quota-line="">
          <span data-usage-quota-name="">{link.label}</span>
          <ManageUsageButton link={link} />
        </div>
      ))}
      {showChatGptSharing && !chatGptOnCodexRow ? <ChatGptSharingLine /> : null}
      {notices.map((notice) => (
        <p key={notice} data-usage-muted-line="">
          {notice}
        </p>
      ))}
    </div>
  );
}

function ChatGptSharingLine() {
  return (
    <div data-usage-quota-line="">
      <span data-usage-quota-name="">
        <T>ChatGPT shared usage</T>
      </span>
      <ChatGptUsageButton size="xs" />
    </div>
  );
}

function windowLabel(pool: LimitPool, window: LimitPoolWindow, m: ReturnType<typeof useMessages>) {
  return pool.driver === "cursor"
    ? (cursorUsageWindowDetails(window.id, pool, m)?.label ?? window.label)
    : window.label;
}

function MeterRowView({
  row,
  now,
  index,
  open,
  onToggle,
  links,
  showChatGptSharing,
}: {
  readonly row: MeterRow;
  readonly now: number;
  readonly index: number;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly links: readonly ExternalUsageLink[];
  readonly showChatGptSharing: boolean;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const detailId = useId();
  const { reading, pool, binding } = row;
  const label = driverLabel(pool.driver);
  const resetsAt = limitResetsAt(reading);
  const resetMs = resetsAt === undefined ? null : Date.parse(resetsAt) - now;
  const resetText =
    resetMs === null || !Number.isFinite(resetMs)
      ? null
      : resetMs <= 0
        ? gt({ context: "a usage window resets" })`now`
        : formatDuration(resetMs, m);
  const tick = paceTickPercent(reading, showUsed);
  const bindingLabel = windowLabel(pool, binding, m);
  const otherWindows = row.windows.filter((window) => window !== binding);
  const [shownLimits, setShownLimits] = useLocalStorage(
    SHOWN_LIMITS_KEY,
    NO_SHOWN_LIMITS,
    ShownLimits,
  );
  const limitKey = (window: LimitPoolWindow) => `${pool.driver}:${window.kind}:${window.id}`;
  const lines = open
    ? otherWindows
    : otherWindows.filter((window) => shownLimits.includes(limitKey(window)));
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    // React bubbles events from the portaled menu here; only the row's own DOM counts.
    if (otherWindows.length === 0 || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    // The keyboard menu key reports no pointer position.
    setMenuPoint(
      event.clientX === 0 && event.clientY === 0
        ? { x: bounds.left, y: bounds.bottom }
        : { x: event.clientX, y: event.clientY },
    );
    setMenuOpen(true);
  };
  return (
    <div
      data-usage-meter-row=""
      data-open={open ? "" : undefined}
      style={{ "--usage-row": index } as CSSProperties}
      onContextMenu={onContextMenu}
    >
      <button
        type="button"
        data-usage-meter-head=""
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        onClick={onToggle}
      >
        <span data-usage-meter-name="">
          <ProviderInstanceIcon
            driverKind={pool.driver}
            displayName={label}
            indicatorBackground="var(--background)"
            className="size-4"
            iconClassName="size-3.5"
          />
          <span>{label}</span>
        </span>
        <span data-usage-meter-figure="" data-usage-tone={reading.tone ?? undefined}>
          {reading.displayed}%
          <small>
            {showUsed ? (
              <T context="consumed usage percentage">used</T>
            ) : (
              <T context="remaining usage percentage">left</T>
            )}
          </small>
        </span>
      </button>
      <SegmentedMeter row={row} tick={tick} now={now} />
      <div data-usage-meter-reset="">
        {resetText ? (
          <span
            data-usage-meter-reset-time=""
            aria-label={gt`Resets in ${{ duration: resetText }}`}
          >
            <RotateCcwIcon aria-hidden />
            {resetText}
          </span>
        ) : null}
        <span data-usage-muted="">{bindingLabel}</span>
      </div>
      {open || lines.length > 0 ? (
        <div id={detailId} data-usage-meter-detail="">
          {lines.map((window) => (
            <WindowLine key={`${window.kind}:${window.id}`} pool={pool} window={window} now={now} />
          ))}
          {open && (links.length > 0 || showChatGptSharing) ? (
            <div data-usage-meter-actions="">
              {links.map((link) => (
                <ManageUsageButton key={link.url} link={link} />
              ))}
              {showChatGptSharing ? <ChatGptUsageButton size="xs" /> : null}
            </div>
          ) : null}
          {otherWindows.length === 0 && links.length === 0 && !showChatGptSharing ? (
            <p data-usage-muted-line="">
              <T>No other windows</T>
            </p>
          ) : null}
        </div>
      ) : null}
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuPopup
          align="start"
          sideOffset={0}
          anchor={
            menuPoint
              ? { getBoundingClientRect: () => new DOMRect(menuPoint.x, menuPoint.y, 0, 0) }
              : null
          }
        >
          <MenuGroup>
            <MenuGroupLabel>
              <T>Also show</T>
            </MenuGroupLabel>
            {otherWindows.map((window) => {
              const key = limitKey(window);
              return (
                <MenuCheckboxItem
                  key={key}
                  checked={shownLimits.includes(key)}
                  onCheckedChange={(checked) =>
                    setShownLimits((current) => [
                      ...current.filter((entry) => entry !== key),
                      ...(checked ? [key] : []),
                    ])
                  }
                >
                  {windowLabel(pool, window, m)}
                </MenuCheckboxItem>
              );
            })}
          </MenuGroup>
        </MenuPopup>
      </Menu>
    </div>
  );
}

/** Another window of the provider: the same meter, small, with its own reading. */
function WindowLine({
  pool,
  window,
  now,
}: {
  readonly pool: LimitPool;
  readonly window: LimitPoolWindow;
  readonly now: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const reading = limitReading(window, now, showUsed);
  const segments = meterSegments(window, showUsed);
  const resetsAt = limitResetsAt(reading);
  const resetMs = resetsAt === undefined ? null : Date.parse(resetsAt) - now;
  const tick = paceTickPercent(reading, showUsed);
  return (
    <div data-usage-window-line="">
      <span data-usage-window-name="">
        <span>{windowLabel(pool, window, m)}</span>
        <span data-usage-muted="">
          {resetMs === null || !Number.isFinite(resetMs)
            ? ""
            : resetMs <= 0
              ? gt({ context: "a usage window resets" })`now`
              : formatDuration(resetMs, m)}
        </span>
      </span>
      <span data-usage-window-meter="" aria-hidden>
        {segments.map((segment) => (
          <span key={segment.key} data-usage-segment-static="">
            <span
              data-usage-fill=""
              data-usage-tone={segment.tone ?? undefined}
              style={{ width: `${segment.displayed}%` }}
            />
          </span>
        ))}
        {tick !== null ? <span data-usage-pace="" style={{ left: `${tick}%` }} /> : null}
      </span>
      <span data-usage-window-figure="" data-usage-tone={reading.tone ?? undefined}>
        {showUsed
          ? gt`${{ used: reading.displayed }}% used`
          : gt`${{ remaining: reading.displayed }}% left`}
      </span>
    </div>
  );
}

function SegmentedMeter({
  row,
  tick,
  now,
}: {
  readonly row: MeterRow;
  readonly tick: number | null;
  readonly now: number;
}) {
  const [meter, setMeter] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the meter so narrow segments drop their inline label
  useLayoutEffect(() => {
    if (!meter) return;
    const measure = () => setWidth(meter.getBoundingClientRect().width);
    measure();
    return observeResize(meter, measure);
  }, [meter]);
  const count = row.segments.length;
  const segmentWidth = count === 0 ? 0 : (width - SEGMENT_GAP * (count - 1)) / count;
  // A single account's segment would repeat the row's number.
  const showLabels = count > 1 && segmentWidth >= SEGMENT_LABEL_MIN_WIDTH;
  return (
    <div ref={setMeter} data-usage-meter="">
      {row.segments.map((segment) =>
        segment.account.redeem ? (
          <RedeemableSegment
            key={segment.key}
            segment={segment}
            pool={row.binding}
            redeemAt={segment.account.redeem}
            showLabel={showLabels}
            now={now}
          />
        ) : (
          <SegmentButton
            key={segment.key}
            segment={segment}
            pool={row.binding}
            redeem={null}
            showLabel={showLabels}
            now={now}
          />
        ),
      )}
      {tick !== null ? <span data-usage-pace="" style={{ left: `${tick}%` }} /> : null}
    </div>
  );
}

function RedeemableSegment({
  redeemAt,
  ...props
}: Omit<Parameters<typeof SegmentButton>[0], "redeem"> & {
  readonly redeemAt: NonNullable<LimitAccount["redeem"]>;
}) {
  const redeem = useResetCredit(redeemAt.environmentId);
  const gt = useGT();
  return (
    <>
      <SegmentButton redeem={redeem} {...props} />
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
      {/* The card closed before the confirm, so progress and the outcome need a home outside it. */}
      {redeem.busy || redeem.status ? (
        <span role="status" data-usage-meter-status="">
          {`${props.segment.tag ?? driverLabel(props.segment.account.driver)} `}
          {redeem.busy ? gt`Using reset credit…` : redeem.status}
        </span>
      ) : null}
    </>
  );
}

function SegmentButton({
  segment,
  pool,
  redeem,
  showLabel,
  now,
}: {
  readonly segment: MeterSegment;
  readonly pool: LimitPoolWindow;
  readonly redeem: ReturnType<typeof useResetCredit> | null;
  readonly showLabel: boolean;
  readonly now: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const handle = use(SegmentCardContext);
  const gt = useGT();
  const m = useMessages();
  const triggerId = useId();
  const { account, window } = segment;
  const name = segment.tag ?? driverLabel(account.driver);
  const resetsIn = window ? formatResetsIn(window, now, m) : null;
  const timeLeft = window ? paceRemainingPercent(window, now) : null;
  const label = window
    ? [
        showUsed
          ? gt`${{ name }}: ${{ used: segment.displayed }}% used`
          : gt`${{ name }}: ${{ remaining: segment.left }}% left`,
        resetsIn,
        timeLeft === null ? null : gt`${{ timeLeft }}% of the window left`,
      ]
        .filter(Boolean)
        .join(", ")
    : gt`${{ name }}: $0 cap`;
  const payload: SegmentPayload = { segment, pool, redeem };
  // Keyboard focus shows the card as hover does, without moving focus into it.
  const onFocus = (event: FocusEvent<HTMLButtonElement>) => {
    if (handle && event.currentTarget.matches(":focus-visible")) handle.open(triggerId);
  };
  const onBlur = (event: FocusEvent<HTMLButtonElement>) => {
    const next = event.relatedTarget;
    if (
      next instanceof Element &&
      (next.closest("[data-usage-segment-card]") || next.closest("[data-usage-segment]"))
    ) {
      return;
    }
    handle?.close();
  };
  return (
    <PopoverTrigger
      id={triggerId}
      handle={handle ?? undefined}
      payload={payload}
      openOnHover
      delay={80}
      render={
        <button
          type="button"
          data-usage-segment=""
          data-empty={window === null ? "" : undefined}
          aria-label={label}
          onFocus={onFocus}
          onBlur={onBlur}
        />
      }
    >
      <span
        aria-hidden
        data-usage-fill=""
        data-usage-tone={segment.tone ?? undefined}
        style={{ width: `${segment.displayed}%` }}
      />
      {showLabel ? (
        <span aria-hidden data-usage-segment-label="">
          {segment.tag ? <span data-usage-tag="">{segment.tag}</span> : null}
          {window ? `${segment.displayed}%` : gt`$0 cap`}
        </span>
      ) : null}
    </PopoverTrigger>
  );
}

function ActiveSegmentCard({
  handle,
  actions,
  payload,
  pools,
  now,
}: {
  readonly handle: ReturnType<typeof PopoverCreateHandle<SegmentPayload>>;
  readonly actions: RefObject<PopoverPrimitive.Root.Actions | null>;
  readonly payload: SegmentPayload;
  readonly pools: readonly LimitPool[];
  readonly now: number;
}) {
  const available = pools.some((pool) =>
    pool.accounts.some((account) => account.key === payload.segment.account.key),
  );
  // The trigger is gone, so the card has nothing to anchor to; unmount it before paint.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the card and unmounts the Base UI popup before paint when its segment is gone
  useLayoutEffect(() => {
    if (available) return;
    handle.close();
    actions.current?.unmount();
  }, [available, handle, actions]);
  return (
    <PopoverPopup
      side="top"
      sideOffset={8}
      padding="compact"
      // Focus stays on a segment opened by keyboard focus; a click moves it in, to reach actions.
      initialFocus={(openType) => openType !== ""}
    >
      <SegmentCard
        {...payload}
        now={now}
        onRedeem={(choice) => {
          handle.close();
          payload.redeem?.confirm(choice);
        }}
      />
    </PopoverPopup>
  );
}

/** The account behind a segment: every window it reports, and its reset credits. */
function SegmentCard({
  segment,
  pool,
  redeem,
  now,
  onRedeem,
}: SegmentPayload & {
  readonly now: number;
  readonly onRedeem: (choice: ResetCreditChoice) => void;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const m = useMessages();
  const { account } = segment;
  const windows = sortUsageWindows(account.driver, account.limits.windows);
  const shown = segment.window;
  const timeLeft = shown ? paceRemainingPercent(shown, now) : null;
  const refill = pool.resets.find((reset) => reset.member.account.key === account.key);
  const where =
    account.environments.length > 0
      ? account.environments.map((environment) => environment.label).join(", ")
      : account.sourceLabel;
  const choices =
    redeem && account.redeem && account.limits.resetCredits?.availableCount
      ? resetCreditChoices(account.limits.resetCredits, account.redeem.input, now, true, m)
      : [];
  const title = account.displayName ?? driverLabel(account.driver);
  const tag = accountTag(account);
  return (
    <div data-usage-segment-card="">
      <div data-usage-card-title="">
        {tag && tag !== title ? <span data-usage-tag="">{tag}</span> : null}
        <span>{title}</span>
        {account.plan ? <span data-usage-muted="">{account.plan}</span> : null}
      </div>
      {account.email ? (
        <RedactedSensitiveText
          value={account.email}
          ariaLabel={gt`Toggle account email visibility`}
          revealTooltip={gt`Click to reveal email`}
          hideTooltip={gt`Click to hide email`}
          className="w-fit"
        />
      ) : null}
      {where ? <span data-usage-muted="">{where}</span> : null}
      <dl data-usage-card-rows="">
        {windows.map((window) => {
          const left = remainingPercent(window);
          const reading = limitReading(window, now, showUsed);
          return (
            <div key={window.id}>
              <dt>{window.label}</dt>
              <dd data-usage-tone={reading.tone ?? undefined}>
                {showUsed
                  ? gt`${{ used: usageLimitDisplayPercent(left, true) }}% used`
                  : gt`${{ remaining: left }}% left`}
              </dd>
              <dd data-usage-muted="">
                {window.resetsAt
                  ? formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)
                  : ""}
              </dd>
            </div>
          );
        })}
        {timeLeft !== null ? (
          <div>
            <dt>
              <T>Even pace</T>
            </dt>
            <dd data-usage-card-wide="">
              {showUsed
                ? gt`${{ elapsed: usageLimitDisplayPercent(timeLeft, true) }}% used by now`
                : gt`${{ timeLeft }}% left by now`}
            </dd>
          </div>
        ) : null}
        {refill && refill.restoresPercent > 0 && pool.members.length > 1 ? (
          <div>
            <dt>{gt({ context: "a reset credit restores part of the pool" })`Restores`}</dt>
            <dd data-usage-card-wide="">{gt`+${{ percent: refill.restoresPercent }}% of pool`}</dd>
          </div>
        ) : null}
      </dl>
      {choices.length > 0 && redeem ? (
        <div data-usage-card-actions="">
          {choices.map((choice) => (
            <span key={choice.key}>
              <span data-usage-muted="">{choice.summary}</span>
              {choice.availableCount > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={redeem.busy || !redeem.canManageProviders}
                  onClick={() => onRedeem(choice)}
                >
                  {redeem.busy ? gt`Using…` : choice.actionLabel}
                </Button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ExternalUsageMessage({ link }: { readonly link: ExternalUsageLink }) {
  return link.url === CHATGPT_USAGE_URL ? (
    <T>
      T3 Code cannot show limits for ChatGPT connections. View your usage in ChatGPT, or use a Codex
      CLI subscription login to see limits here.
    </T>
  ) : (
    (link.message ?? null)
  );
}

/** Opens the provider's own usage page; what it covers is in the tooltip, not on the page. */
function ManageUsageButton({ link }: { readonly link: ExternalUsageLink }) {
  const gt = useGT();
  return (
    <SharedTooltipTrigger
      render={
        <Button
          variant="ghost-muted"
          size="xs"
          onClick={() => void ensureLocalApi().shell.openExternal(link.url)}
        />
      }
      label={
        <span className="flex max-w-72 flex-col gap-0.5">
          <span>
            <ExternalUsageMessage link={link} />
          </span>
          <span className="text-muted-foreground">{link.accounts.join(", ")}</span>
        </span>
      }
    >
      {gt`Manage usage`}
      <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
    </SharedTooltipTrigger>
  );
}
