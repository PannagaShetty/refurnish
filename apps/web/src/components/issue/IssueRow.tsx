import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import { T } from "gt-react";
import { MessageSquareIcon } from "~/classicIcons";
import { memo } from "react";

import { cn } from "~/lib/utils";

import { InboxRowContent, PULL_REQUEST_ROW_NUMBER_CLASS } from "../pullRequest/PullRequestListRow";
import { PullRequestActorAvatar } from "../pullRequest/pullRequestPresentation";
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
  const location = environmentLabel ? `${entry.scope} · ${environmentLabel}` : entry.scope;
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
          "@container/inbox-row flex min-w-0 flex-1 cursor-pointer gap-2 rounded-lg px-3 text-left text-body focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
          assignedToYou ? "items-start py-1.5" : "h-8 items-center",
        )}
      >
        <InboxRowContent
          title={entry.title}
          identity={
            <>
              <span
                className={cn(PULL_REQUEST_ROW_NUMBER_CLASS, "text-ink-faint")}
                title={location}
              >
                {entry.displayKey}
              </span>
              {showTracker ? (
                <span className="inline-flex shrink-0 text-ink-faint">
                  <tracker.Icon aria-hidden className="size-3" />
                  <span className="sr-only">{tracker.providerName}</span>
                </span>
              ) : null}
            </>
          }
          reason={
            assignedToYou ? (
              <span className="truncate">
                <T>Assigned to you</T>
              </span>
            ) : null
          }
          scope={showScope ? location : environmentLabel}
          labels={entry.labels}
          status={
            plainOpen ? null : (
              <span className="truncate" title={entry.state.name}>
                {entry.state.name}
              </span>
            )
          }
          counts={
            <>
              <span className="hidden w-10 items-center justify-end -space-x-1 @lg/inbox-row:flex">
                {entry.assignees.slice(0, 3).map((assignee) => (
                  <PullRequestActorAvatar
                    key={assignee.login}
                    actor={assignee}
                    className="ring-1 ring-background"
                  />
                ))}
              </span>
              <span className="inline-flex min-w-10 items-center justify-end gap-1 tabular-nums">
                {entry.commentCount > 0 ? (
                  <>
                    <MessageSquareIcon aria-hidden className="size-3" />
                    {entry.commentCount}
                  </>
                ) : null}
              </span>
            </>
          }
          updatedAt={entry.updatedAt}
        />
      </button>
    </div>
  );
}

export const IssueRow = memo(IssueRowImpl);
