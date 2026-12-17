import type { PullRequestAction } from "@t3tools/contracts";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { T, useMessages } from "gt-react";
import { SearchIcon } from "~/classicIcons";
import { PullRequestChangeBreakdownStat } from "./PullRequestChangeBreakdownStat";
import { PullRequestStackPopover } from "./PullRequestStackPopover";
import {
  PullRequestNeedAction,
  PullRequestSpeedActions,
  type PullRequestSpeedActionResult,
} from "./PullRequestSpeedActions";
import { Fragment, memo, type ReactNode, type RefCallback } from "react";

import type { MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import { getSourceControlPresentationForKind } from "~/sourceControlPresentation";

import { PullRequestChecksPopover } from "./PullRequestChecksPopover";
import { pullRequestPanelReference } from "./usePullRequestDetail";
import type { EnvironmentPullRequestEntry, PullRequestNeed } from "./pullRequestList.logic";
import { openOnHostLabel, showPullRequestLinkContextMenu } from "./pullRequestLinkContextMenu";
import { RelativeTime } from "~/components/RelativeTime";
import { textDirection } from "~/textDirection";
import { PULL_REQUEST_ROW_NUMBER_CLASS, PullRequestRowAuthor } from "./PullRequestListRow";
import { PullRequestPrivateMark } from "./PullRequestDetailLayout";
import {
  PullRequestLabelChip,
  pullRequestNeedReason,
  resolvePullRequestConflict,
  resolvePullRequestState,
  reviewDecisionPresentation,
} from "./pullRequestPresentation";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const LABEL_SLOTS = [
  { overflow: "@xl/pr-row-meta:hidden" },
  { overflow: "@3xl/pr-row-meta:hidden" },
  { overflow: "" },
] as const;

function PullRequestRowLabels({ labels }: { labels: EnvironmentPullRequestEntry["labels"] }) {
  if (labels.length === 0) return null;
  return (
    <span className="flex min-w-0 items-center gap-1">
      {LABEL_SLOTS.map((slot, index) => {
        const label = labels[index];
        if (!label) return null;
        const remaining = labels.length - index - 1;
        return (
          <PullRequestLabelChip
            key={label.name}
            label={label}
            className={
              index === 0
                ? ""
                : index === 1
                  ? "hidden @xl/pr-row-meta:inline-flex"
                  : "hidden @3xl/pr-row-meta:inline-flex"
            }
          >
            {remaining > 0 ? (
              <span className={cn("shrink-0", slot.overflow)}>+{remaining}</span>
            ) : null}
          </PullRequestLabelChip>
        );
      })}
    </span>
  );
}

/** A status is a word on the row's muted line; only failing checks add a mark. */
function PullRequestRowStatusWord({ children }: { children: ReactNode }) {
  return <span className="min-w-0 truncate">{children}</span>;
}

/** The checks rollup as a label that opens the checks popover, or null when the host has none. */
function pullRequestRowChecks(entry: EnvironmentPullRequestEntry, label: ReactNode) {
  return entry.checksState === undefined ? null : (
    <PullRequestChecksPopover
      checksState={entry.checksState}
      environmentId={entry.environmentId}
      reference={{
        ...pullRequestPanelReference({ ...entry, host: entry.host.toLowerCase() }),
        allowStale: false,
      }}
      label={<span className="truncate">{label}</span>}
      labelMark="failing-dot"
    />
  );
}

/**
 * What a quiet row's pull request waits on, in a word, when it is more than plainly open: closed
 * or merged, failing checks, conflicts, requested changes, a draft, your review, running checks,
 * or ready to merge. Null for an open pull request with nothing to say.
 */
function pullRequestRowStatus(entry: EnvironmentPullRequestEntry, resolve: MessageResolver) {
  if (entry.state !== "open") {
    return (
      <PullRequestRowStatusWord>
        {resolvePullRequestState(entry, resolve).label}
      </PullRequestRowStatusWord>
    );
  }
  if (entry.checksState === "failing") return pullRequestRowChecks(entry, <T>Checks failing</T>);
  // A draft's conflict outranks the draft here; the shared resolver hides it for other callers.
  const conflict = resolvePullRequestConflict({ ...entry, isDraft: false }, resolve);
  if (conflict) {
    return (
      <SharedTooltipTrigger
        render={<span className="flex min-w-0 items-center" />}
        label={conflict.label}
      >
        <span className="truncate">{conflict.label}</span>
      </SharedTooltipTrigger>
    );
  }
  const review =
    entry.reviewDecision === undefined ? null : reviewDecisionPresentation(entry.reviewDecision);
  if (review && entry.reviewDecision === "changes-requested") {
    return <PullRequestRowStatusWord>{resolve(review.label)}</PullRequestRowStatusWord>;
  }
  if (entry.isDraft) {
    const draft = resolvePullRequestState(entry, resolve);
    return <PullRequestRowStatusWord>{draft.label}</PullRequestRowStatusWord>;
  }
  if (entry.viewerReviewRequested) {
    return (
      <PullRequestRowStatusWord>
        <T>Your review</T>
      </PullRequestRowStatusWord>
    );
  }
  if (entry.checksState === "pending") return pullRequestRowChecks(entry, <T>Checks running</T>);
  if (review && entry.reviewDecision === "approved") {
    return (
      pullRequestRowChecks(entry, <T>Ready to merge</T>) ?? (
        <PullRequestRowStatusWord>{resolve(review.label)}</PullRequestRowStatusWord>
      )
    );
  }
  return null;
}

export type PullRequestRowTarget = Pick<
  EnvironmentPullRequestEntry,
  "environmentId" | "projectId" | "host" | "repository" | "number"
>;

const ROW_DOT = "·";

function PullRequestRowImpl({
  entry,
  need,
  selected,
  showProjectTitle,
  showProvider,
  environmentLabel,
  matchedElsewhere,
  statsKey,
  statsRef,
  onSelect,
  onIntent,
  hostActions,
  onActed,
  closing = false,
  sweeping = false,
  onCloseSweepStart,
}: {
  entry: EnvironmentPullRequestEntry;
  /** Why it needs the viewer; a row that needs them reads at full strength over two lines. */
  need: PullRequestNeed | null;
  selected: boolean;
  showProjectTitle: boolean;
  showProvider: boolean;
  environmentLabel?: string;
  matchedElsewhere?: boolean;
  /** Visibility key for deferred line-count reads. */
  statsKey?: string;
  statsRef?: RefCallback<HTMLDivElement>;
  onSelect: (entry: PullRequestRowTarget) => void;
  /** The row the pointer or focus rests on, or null when it leaves. */
  onIntent?: (entry: PullRequestRowTarget | null) => void;
  hostActions: ReadonlySet<PullRequestAction>;
  onActed: (result: PullRequestSpeedActionResult) => void;
  closing?: boolean;
  sweeping?: boolean;
  onCloseSweepStart?: (entry: EnvironmentPullRequestEntry, event: PointerEvent) => void;
}) {
  const m = useMessages();
  const { Icon, providerName, terminology } = getSourceControlPresentationForKind(entry.provider);
  const reference = {
    projectId: entry.projectId,
    host: entry.host,
    repository: entry.repository,
    number: entry.number,
  };
  const number = (
    <span
      className={cn(PULL_REQUEST_ROW_NUMBER_CLASS, "text-ink-faint")}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void showPullRequestLinkContextMenu({
          url: entry.url,
          openLabel: openOnHostLabel(sourceControlClients.get(entry.provider), m),
          position: { x: event.clientX, y: event.clientY },
          source: contextMenuSourceOf(event),
        });
      }}
    >
      #{entry.number}
    </span>
  );
  const privateMark =
    entry.visibility === "private" ? (
      <PullRequestPrivateMark className="size-3 text-ink-faint" />
    ) : null;
  // Everything else the row knows, faint: where it lives, who wrote it, its labels, its stack
  // and its size. Each stays a hover card or menu, as before.
  const extras = [
    matchedElsewhere ? (
      <SharedTooltipTrigger
        key="matched"
        render={<span className="flex shrink-0 items-center gap-1" />}
        label={<T>Matched in the description</T>}
      >
        <SearchIcon aria-hidden className="size-3 shrink-0" />
        <span className="sr-only">
          <T>matched in the description</T>
        </span>
      </SharedTooltipTrigger>
    ) : null,
    showProvider ? (
      <SharedTooltipTrigger
        key="provider"
        render={<span className="inline-flex shrink-0" />}
        label={providerName}
      >
        <Icon aria-label={providerName} className="size-3" />
      </SharedTooltipTrigger>
    ) : null,
    // Who wrote it matters for a review; a quiet row leaves it to its hover card and search.
    need?.kind === "review" ? (
      <PullRequestRowAuthor
        key="author"
        actor={entry.author}
        className="min-w-3.5 max-w-40"
        labelClassName="sr-only @xs/pr-row-meta:not-sr-only @xs/pr-row-meta:truncate"
      />
    ) : null,
    showProjectTitle ? (
      <span key="repository" className="min-w-0 truncate">
        {entry.repository}
      </span>
    ) : null,
    environmentLabel ? (
      <span key="environment" className="min-w-0 max-w-32 truncate">
        {environmentLabel}
      </span>
    ) : null,
    entry.labels.length > 0 ? (
      <span key="labels" className="hidden min-w-0 @lg/pr-row-meta:flex">
        <PullRequestRowLabels labels={entry.labels} />
      </span>
    ) : null,
    entry.stack ? (
      <PullRequestStackPopover
        key="stack"
        environmentId={entry.environmentId}
        reference={reference}
        membership={entry.stack}
        onSelect={(target) =>
          onSelect({ ...target, host: entry.host, environmentId: entry.environmentId })
        }
      />
    ) : null,
    <PullRequestChangeBreakdownStat
      key="diff"
      environmentId={entry.environmentId}
      reference={reference}
      additions={entry.additions}
      deletions={entry.deletions}
      className="shrink-0 font-mono"
    />,
  ].filter((part) => part !== null);
  const updated = entry.updatedAt ? (
    <span key="updated" className="shrink-0 whitespace-nowrap tabular-nums">
      <RelativeTime timestamp={entry.updatedAt} />
    </span>
  ) : null;
  const status = need === null ? pullRequestRowStatus(entry, m) : null;
  return (
    <div
      ref={statsRef}
      data-pull-request-stats-key={statsKey}
      data-pull-request-key={statsKey}
      data-pull-request-row={need === null ? "quiet" : "needs"}
      className={cn(
        "group/pr-row relative flex items-center rounded-lg transition-colors duration-(--duration-hover) [content-visibility:auto]",
        need === null
          ? "[contain-intrinsic-block-size:32px]"
          : "[contain-intrinsic-block-size:48px]",
        selected
          ? "bg-fill-active forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
          : "hover:bg-fill-hover",
      )}
    >
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(entry)}
        onPointerEnter={() => onIntent?.(entry)}
        onPointerLeave={(event) => {
          if (event.currentTarget !== document.activeElement) onIntent?.(null);
        }}
        onFocus={() => onIntent?.(entry)}
        onBlur={(event) => {
          if (!event.currentTarget.matches(":hover")) onIntent?.(null);
        }}
        className={cn(
          "@container/pr-row-meta flex min-w-0 flex-1 cursor-pointer gap-2 rounded-lg px-3 text-left text-body focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
          need === null ? "h-8 items-center" : "items-start py-1.5",
        )}
      >
        {need === null ? (
          <>
            {/* Quiet rows line their titles up with the needs rows' titles, past the dot. */}
            <span aria-hidden className="w-2 shrink-0" />
            <span className="flex min-w-0 shrink items-center gap-1.5">
              <span className="min-w-0 truncate text-ink-muted" dir={textDirection(entry.title)}>
                {entry.title}
              </span>
              {number}
              {privateMark}
            </span>
            <span className="ml-auto flex min-w-0 max-w-1/2 shrink-0 items-center justify-end gap-1.5 overflow-hidden pl-3 text-xs text-ink-faint">
              {status ? (
                <span className="flex shrink-0 items-center whitespace-nowrap text-ink-muted">
                  {status}
                </span>
              ) : null}
              {[...extras, updated]
                .filter((part) => part !== null)
                .map((part, index) => (
                  <Fragment key={part.key}>
                    {index > 0 || status ? (
                      <span aria-hidden className="shrink-0">
                        {ROW_DOT}
                      </span>
                    ) : null}
                    {part}
                  </Fragment>
                ))}
            </span>
          </>
        ) : (
          <>
            <span aria-hidden className="mt-1.75 size-1.5 shrink-0 rounded-full bg-warning" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 truncate text-ink" dir={textDirection(entry.title)}>
                  {entry.title}
                </span>
                {number}
                {privateMark}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 overflow-hidden text-xs text-ink-faint">
                <span className="min-w-0 shrink truncate text-ink-muted">
                  {need.kind === "fix" && need.checksFailing
                    ? (pullRequestRowChecks(
                        entry,
                        pullRequestNeedReason(need, entry.baseBranch, m),
                      ) ?? pullRequestNeedReason(need, entry.baseBranch, m))
                    : pullRequestNeedReason(need, entry.baseBranch, m)}
                </span>
                {extras.map((part) => (
                  <Fragment key={part.key}>
                    <span aria-hidden className="shrink-0">
                      {ROW_DOT}
                    </span>
                    {part}
                  </Fragment>
                ))}
              </span>
            </span>
            {/* The age gives its place to the row's action while the row is hovered or focused. */}
            <span className="flex min-w-16 shrink-0 justify-end pt-px text-xs text-ink-muted group-hover/pr-row:invisible group-focus-within/pr-row:invisible">
              {updated}
            </span>
          </>
        )}
      </button>
      {need !== null ? (
        <span
          data-pull-request-need-action
          className="absolute top-1/2 right-2 -translate-y-1/2 opacity-0 transition-opacity duration-(--duration-hover) group-hover/pr-row:opacity-100 group-focus-within/pr-row:opacity-100"
        >
          <PullRequestNeedAction
            entry={entry}
            kind={need.kind}
            hostActions={hostActions}
            terminology={terminology}
            onActed={onActed}
            onOpen={() => onSelect(entry)}
            busy={closing || sweeping}
          />
        </span>
      ) : null}
      {hostActions.size > 0 ? (
        <PullRequestSpeedActions
          entry={entry}
          hostActions={hostActions}
          terminology={terminology}
          onActed={onActed}
          closing={closing}
          sweeping={sweeping}
          {...(onCloseSweepStart ? { onCloseSweepStart } : {})}
        />
      ) : null}
    </div>
  );
}

export const PullRequestRow = memo(PullRequestRowImpl);
