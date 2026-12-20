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
import { memo, type ReactNode, type RefCallback } from "react";

import type { MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import { getSourceControlPresentationForKind } from "~/sourceControlPresentation";

import { PullRequestChecksPopover } from "./PullRequestChecksPopover";
import { pullRequestPanelReference } from "./usePullRequestDetail";
import type { EnvironmentPullRequestEntry, PullRequestNeed } from "./pullRequestList.logic";
import { openOnHostLabel, showPullRequestLinkContextMenu } from "./pullRequestLinkContextMenu";
import {
  InboxRowContent,
  PULL_REQUEST_ROW_NUMBER_CLASS,
  PullRequestRowAuthor,
} from "./PullRequestListRow";
import { PullRequestPrivateMark } from "./PullRequestDetailLayout";
import {
  pullRequestNeedReason,
  resolvePullRequestConflict,
  resolvePullRequestState,
  reviewDecisionPresentation,
} from "./pullRequestPresentation";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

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
  const location = environmentLabel
    ? `${entry.repository} · ${environmentLabel}`
    : entry.repository;
  const number = (
    <span
      className={cn(PULL_REQUEST_ROW_NUMBER_CLASS, "text-ink-faint")}
      title={location}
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
  const reason = need ? pullRequestNeedReason(need, entry.baseBranch, m) : undefined;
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
          "@container/inbox-row flex min-w-0 flex-1 cursor-pointer gap-2 rounded-lg px-3 text-left text-body focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
          need === null ? "h-8 items-center" : "items-start py-1.5",
        )}
      >
        <InboxRowContent
          title={entry.title}
          identity={
            <>
              {number}
              {privateMark}
              {matchedElsewhere ? (
                <SharedTooltipTrigger
                  render={<span className="inline-flex shrink-0 text-ink-faint" />}
                  label={<T>Matched in the description</T>}
                >
                  <SearchIcon aria-hidden className="size-3" />
                  <span className="sr-only">
                    <T>matched in the description</T>
                  </span>
                </SharedTooltipTrigger>
              ) : null}
              {showProvider ? (
                <SharedTooltipTrigger
                  render={<span className="inline-flex shrink-0 text-ink-faint" />}
                  label={providerName}
                >
                  <Icon aria-label={providerName} className="size-3" />
                </SharedTooltipTrigger>
              ) : null}
              {entry.stack ? (
                <PullRequestStackPopover
                  environmentId={entry.environmentId}
                  reference={reference}
                  membership={entry.stack}
                  onSelect={(target) =>
                    onSelect({ ...target, host: entry.host, environmentId: entry.environmentId })
                  }
                />
              ) : null}
            </>
          }
          reason={
            need ? (
              <>
                <span className="flex min-w-0 items-center" title={reason}>
                  {need.kind === "fix" && need.checksFailing ? (
                    (pullRequestRowChecks(entry, reason) ?? reason)
                  ) : (
                    <span className="truncate">{reason}</span>
                  )}
                </span>
                {need.kind === "review" ? (
                  <PullRequestRowAuthor
                    actor={entry.author}
                    className="min-w-3.5 max-w-32 text-ink-faint"
                    labelClassName="sr-only @xl/inbox-row:not-sr-only @xl/inbox-row:truncate"
                  />
                ) : null}
              </>
            ) : null
          }
          scope={showProjectTitle ? location : environmentLabel}
          labels={entry.labels}
          status={need === null ? pullRequestRowStatus(entry, m) : null}
          counts={
            <span className="flex min-w-[7ch] justify-end font-mono group-has-[[data-pull-request-need-action]:focus-within]/pr-row:invisible @lg/inbox-row:min-w-[calc(14ch+0.375rem)]">
              <PullRequestChangeBreakdownStat
                environmentId={entry.environmentId}
                reference={reference}
                additions={entry.additions}
                deletions={entry.deletions}
                className="inline-grid grid-cols-1 gap-0 text-right leading-3 @lg/inbox-row:grid-cols-[repeat(2,minmax(7ch,max-content))] @lg/inbox-row:gap-1.5 @lg/inbox-row:leading-4 [&:not(:hover)>span]:text-ink-faint"
              />
            </span>
          }
          updatedAt={entry.updatedAt}
        />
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
