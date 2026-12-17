import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import { T } from "gt-react";
import { MessageSquareIcon } from "~/classicIcons";
import { Fragment, memo } from "react";

import { RelativeTime } from "~/components/RelativeTime";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

import { PULL_REQUEST_ROW_NUMBER_CLASS } from "../pullRequest/PullRequestListRow";
import {
  PullRequestLabelChip,
  PullRequestActorAvatar,
} from "../pullRequest/pullRequestPresentation";
import { issueTrackerPresentation } from "./issuePresentation";

export type IssueRowTarget = Pick<
  EnvironmentIssueEntry,
  "environmentId" | "projectId" | "tracker" | "host" | "scope" | "key" | "url"
>;

/** Whether an open issue is assigned to the signed-in account the tracker named. */
export function issueAssignedToViewer(
  entry: Pick<EnvironmentIssueEntry, "state" | "assignees">,
  viewer: string | null | undefined,
): boolean {
  const login = viewer?.trim().toLowerCase();
  if (!login || entry.state.category !== "open") return false;
  return entry.assignees.some((assignee) => assignee.login.toLowerCase() === login);
}

/**
 * A page row with the pull-request inbox's rules: an issue assigned to you reads at full strength
 * over two lines with the reason under its title; any other is one quiet line, its state a word
 * only when it is more than plainly open.
 */
function IssueRowImpl({
  entry,
  assignedToYou = false,
  selected,
  showScope,
  showTracker,
  environmentLabel,
  onSelect,
  onIntent,
}: {
  entry: EnvironmentIssueEntry;
  /** Assigned to the viewer, where the tracker said who the viewer is. */
  assignedToYou?: boolean;
  selected: boolean;
  /** Only when the list spans more than one scope, where the key alone is ambiguous. */
  showScope: boolean;
  /** Only when the list spans more than one tracker or host. */
  showTracker: boolean;
  /** Names the server this row was read from, where the list spans more than one. */
  environmentLabel?: string | undefined;
  onSelect: (entry: IssueRowTarget) => void;
  onIntent?: (entry: IssueRowTarget | null) => void;
}) {
  const tracker = issueTrackerPresentation(entry.tracker);
  const plainOpen =
    entry.state.category === "open" && entry.state.name.trim().toLowerCase() === "open";
  const number = (
    <span className={cn(PULL_REQUEST_ROW_NUMBER_CLASS, "text-ink-faint")}>{entry.displayKey}</span>
  );
  const extras = [
    showTracker ? (
      <span key="tracker" className="inline-flex shrink-0 items-center gap-1">
        <tracker.Icon aria-hidden className="size-3" />
        <span className="sr-only">{tracker.providerName}</span>
      </span>
    ) : null,
    showScope ? (
      <span key="scope" className="min-w-0 truncate">
        {entry.scope}
      </span>
    ) : null,
    environmentLabel ? (
      <span key="environment" className="min-w-0 truncate">
        {environmentLabel}
      </span>
    ) : null,
    entry.labels.length > 0 ? (
      <span key="labels" className="hidden min-w-0 items-center gap-1 @xl/issue-row-meta:flex">
        {entry.labels.slice(0, 3).map((label, index) => (
          <PullRequestLabelChip key={label.name} label={label}>
            {index === 2 && entry.labels.length > 3 ? (
              <span className="shrink-0">+{entry.labels.length - 3}</span>
            ) : null}
          </PullRequestLabelChip>
        ))}
      </span>
    ) : null,
    entry.assignees.length > 0 ? (
      <span key="assignees" className="flex shrink-0 items-center -space-x-1">
        {entry.assignees.slice(0, 3).map((assignee) => (
          <PullRequestActorAvatar
            key={assignee.login}
            actor={assignee}
            className="ring-1 ring-background"
          />
        ))}
      </span>
    ) : null,
    entry.commentCount > 0 ? (
      <span key="comments" className="inline-flex shrink-0 items-center gap-0.5 tabular-nums">
        <MessageSquareIcon aria-hidden className="size-3" />
        {entry.commentCount}
      </span>
    ) : null,
  ].filter((part) => part !== null);
  const updated = (
    <span key="updated" className="shrink-0 whitespace-nowrap tabular-nums">
      <RelativeTime timestamp={entry.updatedAt} />
    </span>
  );
  return (
    <div
      data-issue-row={assignedToYou ? "needs" : "quiet"}
      className={cn(
        "flex items-center rounded-lg transition-colors duration-(--duration-hover) [content-visibility:auto]",
        assignedToYou
          ? "[contain-intrinsic-block-size:48px]"
          : "[contain-intrinsic-block-size:32px]",
        // The browser anchors scrolling on the selected row; a write that moves it to the top
        // would drag the list there with it.
        selected
          ? "bg-fill-active [overflow-anchor:none] forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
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
          "@container/issue-row-meta flex min-w-0 flex-1 cursor-pointer gap-2 rounded-lg px-3 text-left text-body focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
          assignedToYou ? "items-start py-1.5" : "h-8 items-center",
        )}
      >
        {assignedToYou ? (
          <>
            <span aria-hidden className="mt-1.75 size-1.5 shrink-0 rounded-full bg-warning" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 truncate text-ink" dir={textDirection(entry.title)}>
                  {entry.title}
                </span>
                {number}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 overflow-hidden text-xs text-ink-faint">
                <span className="shrink-0 text-ink-muted">
                  <T>Assigned to you</T>
                </span>
                {plainOpen ? null : (
                  <>
                    <span aria-hidden>·</span>
                    <span className="shrink-0 text-ink-muted">{entry.state.name}</span>
                  </>
                )}
                {extras.map((part) => (
                  <Fragment key={part.key}>
                    <span aria-hidden className="shrink-0">
                      ·
                    </span>
                    {part}
                  </Fragment>
                ))}
              </span>
            </span>
            <span className="shrink-0 pt-px text-xs text-ink-muted">{updated}</span>
          </>
        ) : (
          <>
            {/* Quiet rows line their titles up with an assigned row's title, past the dot. */}
            <span aria-hidden className="w-2 shrink-0" />
            <span className="flex min-w-0 shrink items-center gap-1.5">
              <span className="min-w-0 truncate text-ink-muted" dir={textDirection(entry.title)}>
                {entry.title}
              </span>
              {number}
            </span>
            <span className="ml-auto flex min-w-0 max-w-1/2 shrink-0 items-center justify-end gap-1.5 pl-3 text-xs text-ink-faint">
              {plainOpen ? null : (
                <span className="min-w-0 truncate text-ink-muted">{entry.state.name}</span>
              )}
              {[...extras, updated].map((part, index) => (
                <Fragment key={part.key}>
                  {index > 0 || !plainOpen ? (
                    <span aria-hidden className="shrink-0">
                      ·
                    </span>
                  ) : null}
                  {part}
                </Fragment>
              ))}
            </span>
          </>
        )}
      </button>
    </div>
  );
}

export const IssueRow = memo(IssueRowImpl);
