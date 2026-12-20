import type {
  PullRequestActor,
  PullRequestLabel,
  PullRequestMergeability,
  PullRequestState,
} from "@t3tools/contracts";
import { Fragment, type ReactNode } from "react";

import { TagIcon } from "~/classicIcons";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { RelativeTime } from "~/components/RelativeTime";

import { MiddleTruncate } from "../ui/middle-truncate";
import {
  PullRequestActorAvatar,
  PullRequestConflictGlyph,
  PullRequestStateGlyph,
} from "./pullRequestPresentation";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const PULL_REQUEST_ROW_CLASS =
  "group/pr-row flex w-full items-center gap-2 rounded-md py-1 pr-1 text-left";

export const PULL_REQUEST_PAGE_ROW_CLASS =
  "min-w-0 flex-1 cursor-pointer px-3 py-2.5 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

export const PULL_REQUEST_ROW_NUMBER_CLASS =
  "shrink-0 font-mono text-xs tabular-nums text-muted-foreground";

/** Keep the label list available without a run of colored badges beside every title. */
function InboxRowLabels({ labels }: { labels: readonly PullRequestLabel[] }) {
  const first = labels[0];
  if (!first) return null;
  const details = labels
    .map((label) => (label.description ? `${label.name} · ${label.description}` : label.name))
    .join("\n");
  return (
    <SharedTooltipTrigger
      render={
        <span className="hidden shrink-0 items-center @md/inbox-row:inline-flex text-inbox-detail text-ink-faint tabular-nums hover:text-ink" />
      }
      label={details}
      className="whitespace-pre-line text-left"
    >
      <span className="sr-only">{details}</span>
      <span aria-hidden className="inline-flex items-center gap-0.5 @4xl/inbox-row:hidden">
        <TagIcon className="size-3" />
        {labels.length}
      </span>
      <span aria-hidden className="hidden max-w-24 items-center gap-1 @4xl/inbox-row:flex">
        <bdi className="truncate">{first.name}</bdi>
        {labels.length > 1 ? <span className="shrink-0">+{labels.length - 1}</span> : null}
      </span>
    </SharedTooltipTrigger>
  );
}

/** Both inboxes reserve the same space for state and age, even before counts arrive. */
export function InboxRowContent({
  title,
  identity,
  reason,
  scope,
  labels,
  status,
  counts,
  updatedAt,
}: {
  title: string;
  identity: ReactNode;
  reason?: ReactNode;
  scope?: string | undefined;
  labels: readonly PullRequestLabel[];
  status?: ReactNode;
  counts: ReactNode;
  updatedAt: string | null | undefined;
}) {
  return (
    <>
      <span aria-hidden className="flex w-2 shrink-0 items-center">
        {reason ? <span className="mt-1.75 size-1.5 rounded-full bg-warning" /> : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2 @2xl/inbox-row:gap-3">
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              className={cn("min-w-0 truncate", reason ? "text-ink" : "text-ink-muted")}
              dir={textDirection(title)}
            >
              {title}
            </span>
            {scope ? <span className="sr-only @2xl/inbox-row:hidden">{scope}</span> : null}
            {identity}
          </span>
          <InboxRowLabels labels={labels} />
          {scope ? (
            <SharedTooltipTrigger
              render={
                <span className="hidden w-28 shrink-0 truncate text-inbox-detail text-ink-faint @2xl/inbox-row:block @5xl/inbox-row:w-36" />
              }
              label={scope}
            >
              {scope}
            </SharedTooltipTrigger>
          ) : null}
          {status || scope || labels.length > 0 ? (
            <span className="flex w-30 shrink-0 items-center overflow-hidden text-xs whitespace-nowrap text-ink-muted @max-lg/inbox-row:max-w-[22cqi] @max-lg/inbox-row:empty:hidden">
              {status}
            </span>
          ) : null}
        </span>
        {reason ? (
          <span className="flex min-w-0 items-center gap-2 truncate text-xs text-ink-muted">
            {reason}
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          "flex shrink-0 items-center gap-2 text-inbox-detail text-ink-faint @2xl/inbox-row:gap-3",
          reason ? "pt-px" : undefined,
        )}
      >
        {counts}
        <span
          className={cn(
            "w-16 truncate text-right tabular-nums @max-md/inbox-row:w-12",
            reason
              ? "group-hover/pr-row:invisible group-focus-within/pr-row:invisible"
              : "@max-md/inbox-row:hidden",
          )}
        >
          {updatedAt ? <RelativeTime timestamp={updatedAt} /> : null}
        </span>
      </span>
    </>
  );
}

export function PullRequestRowGlyph({
  state,
  isDraft,
  mergeability,
  baseBranch,
  below,
  className,
}: {
  state: PullRequestState;
  isDraft: boolean;
  mergeability?: PullRequestMergeability | undefined;
  baseBranch?: string | undefined;
  below?: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("flex w-4 shrink-0 flex-col items-center gap-0.5", className)}>
      <span className="relative inline-flex">
        <PullRequestStateGlyph state={state} isDraft={isDraft} />
        {/* Offset the wrapper to keep the badge-sized tooltip trigger anchored. */}
        <span className="absolute -right-1 -bottom-1 inline-flex">
          <PullRequestConflictGlyph
            state={state}
            isDraft={isDraft}
            {...(mergeability === undefined ? {} : { mergeability })}
            {...(baseBranch === undefined ? {} : { baseBranch })}
            className="size-3 fill-background [stroke-width:2.5]"
          />
        </span>
      </span>
      {below ? <span className="inline-flex text-2xs">{below}</span> : null}
    </span>
  );
}

export function PullRequestRowLines({
  number,
  title,
  status,
  signals,
  meta,
  metaClassName,
  metaStatus,
  updatedAt,
  layout = "panel",
}: {
  number: ReactNode;
  title: string;
  status?: ReactNode;
  signals?: ReactNode;
  meta?: ReactNode;
  metaClassName?: string;
  /** Right of the second line, before the time: what the pull request is waiting on. */
  metaStatus?: ReactNode;
  updatedAt?: string | null | undefined;
  /** Page rows read title first with the number after it; narrow panels lead with the number. */
  layout?: "panel" | "page";
}) {
  if (layout === "page") {
    // A page row has no status column: what it waits on, its counts and its time follow the
    // repository on the muted second line.
    const trailing = [
      metaStatus ? (
        <span key="status" className="flex min-w-0 items-center gap-1.5">
          {metaStatus}
        </span>
      ) : null,
      status ? (
        <span key="counts" className="flex shrink-0 items-center gap-1.5">
          {status}
        </span>
      ) : null,
      updatedAt ? (
        <span key="time" className="shrink-0 whitespace-nowrap tabular-nums">
          <RelativeTime timestamp={updatedAt} />
        </span>
      ) : null,
    ].filter((part) => part !== null);
    return (
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5 @max-md/issue-list:flex-wrap @max-md/issue-list:gap-y-1 @max-md/pr-list:flex-wrap @max-md/pr-list:gap-y-1">
          <span
            className="min-w-0 truncate text-inbox-title text-foreground @max-md/issue-list:w-full @max-md/issue-list:line-clamp-2 @max-md/issue-list:whitespace-normal @max-md/issue-list:wrap-anywhere @max-md/pr-list:w-full @max-md/pr-list:line-clamp-2 @max-md/pr-list:whitespace-normal @max-md/pr-list:wrap-anywhere"
            dir={textDirection(title)}
          >
            {title}
          </span>
          {number}
          {signals ? (
            <span className="flex shrink-0 items-center gap-1 text-2xs">{signals}</span>
          ) : null}
        </span>
        <span
          className={cn(
            "mt-0.5 flex min-w-0 items-center gap-1.5 overflow-hidden text-xs text-muted-foreground",
            metaClassName,
          )}
        >
          {meta ? (
            <span className="flex min-w-0 shrink items-center gap-1.5 overflow-hidden">{meta}</span>
          ) : null}
          {trailing.map((part, index) => (
            <Fragment key={part.key}>
              {meta || index > 0 ? (
                <span aria-hidden className="shrink-0 text-muted-foreground/70">
                  ·
                </span>
              ) : null}
              {part}
            </Fragment>
          ))}
        </span>
      </span>
    );
  }
  return (
    <span className="min-w-0 flex-1">
      <span className="flex min-w-0 items-center gap-1.5">
        {number}
        <span className="min-w-0 truncate text-sm" dir={textDirection(title)}>
          {title}
        </span>
        {signals ? (
          <span className="flex shrink-0 items-center gap-1 text-2xs">{signals}</span>
        ) : null}
        {status ? (
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-2xs">{status}</span>
        ) : null}
      </span>
      <span
        className={cn(
          "flex min-w-0 items-center gap-1.5 overflow-hidden text-2xs text-muted-foreground",
          metaStatus && "@max-md/pr-list:flex-wrap @max-md/pr-list:gap-y-1",
          metaClassName,
        )}
      >
        {meta}
        {metaStatus ? (
          <span className="ml-auto flex min-w-0 max-w-3/5 shrink-0 items-center gap-2 pl-2 @max-md/pr-list:ml-0 @max-md/pr-list:max-w-none @max-md/pr-list:basis-full @max-md/pr-list:justify-between @max-md/pr-list:pl-0">
            {metaStatus}
            {updatedAt ? (
              <span className="shrink-0 whitespace-nowrap tabular-nums">
                <RelativeTime timestamp={updatedAt} />
              </span>
            ) : null}
          </span>
        ) : updatedAt ? (
          <span className="ml-auto shrink-0 whitespace-nowrap tabular-nums">
            <RelativeTime timestamp={updatedAt} />
          </span>
        ) : null}
      </span>
    </span>
  );
}

export function PullRequestRowAuthor({
  actor,
  className,
  labelClassName,
}: {
  actor: PullRequestActor | null;
  className?: string;
  labelClassName?: string;
}) {
  const login = actor?.login ?? "ghost";
  return (
    <SharedTooltipTrigger
      render={<span className={cn("inline-flex min-w-0 items-center gap-1", className)} />}
      label={actor?.name && actor.name !== login ? `${actor.name} (@${login})` : login}
    >
      <PullRequestActorAvatar actor={actor} className="size-3.5" />
      <span className={cn("truncate", labelClassName)}>{login}</span>
    </SharedTooltipTrigger>
  );
}

export function PullRequestRowBranches({ head, base }: { head: string; base: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1 font-mono">
      {/* Cap-aligned so the mono branches sit on the sans author's baseline. */}
      <MiddleTruncate value={head} variant="cap-aligned" />
      <span className="shrink-0 [text-box:trim-both_cap_alphabetic]">→</span>
      <MiddleTruncate value={base} variant="cap-aligned" className="max-w-[45%] shrink-0" />
    </span>
  );
}
