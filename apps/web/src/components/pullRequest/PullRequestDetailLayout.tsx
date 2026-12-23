import { useGT } from "gt-react";
import { ArrowLeftIcon, FileDiffIcon, LockIcon } from "~/classicIcons";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";

import { cn } from "~/lib/utils";

import { Badge } from "../ui/badge";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { PullRequestCheckStatusIcon, PullRequestMetaLine } from "./pullRequestPresentation";

export function PullRequestPrivateMark({ className }: { className?: string }) {
  const gt = useGT();
  const label = gt`Private`;
  return (
    <SharedTooltipTrigger
      render={<LockIcon role="img" aria-label={label} className={cn("shrink-0", className)} />}
      label={label}
    />
  );
}

export function PullRequestPrivateBadge() {
  const gt = useGT();
  return (
    <Badge size="control" variant="outline">
      <span className="flex items-center gap-1 text-muted-foreground">
        <LockIcon className="size-3.5" />
        {gt`Private`}
      </span>
    </Badge>
  );
}

export function PullRequestDetailHeaderBody({
  title,
  author,
  updated,
  checkout,
  base,
  head,
  files,
  diffStat,
  state,
}: {
  title: ReactNode;
  author: ReactNode;
  updated: ReactNode;
  checkout?: ReactNode;
  base: ReactNode;
  head: ReactNode;
  files: ReactNode;
  diffStat: ReactNode;
  /** The one sentence for where the pull request stands, with the action it calls for. */
  state?: ReactNode;
}) {
  const gt = useGT();
  // Two fixed lines under the title: who and when with the checkout command, then the branches with
  // what changed. A narrow panel shortens the branch before it moves the numbers to their own line.
  return (
    <div className="col-span-2 mt-1 min-w-0 px-4 pb-3">
      {title}
      <div className="mt-1.5 flex min-h-5 min-w-0 items-center justify-between gap-3 text-xs text-ink-muted">
        {/* Only the command shortens for ordinary names; it copies in full either way. */}
        <PullRequestMetaLine className="max-w-3/4 shrink-0 whitespace-nowrap">
          {author}
          {updated}
        </PullRequestMetaLine>
        {checkout}
      </div>
      <div className="mt-1.5 flex min-h-5 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
        <span className="flex min-w-0 flex-1 basis-40 items-center gap-1.5 font-mono">
          {base}
          <ArrowLeftIcon
            aria-label={gt({
              context:
                "screen reader label for an arrow between the base branch, read before it, and the head branch, read after it",
            })`receives changes from`}
            className="size-3.5 shrink-0 opacity-60"
          />
          {head}
        </span>
        <span className="inline-flex shrink-0 items-baseline gap-2">
          <span className="inline-flex items-baseline gap-1.5 tabular-nums">
            <FileDiffIcon aria-hidden className="size-3.5 self-center" />
            {files}
          </span>
          {diffStat}
        </span>
      </div>
      {state}
    </div>
  );
}

/**
 * Where the pull request stands, in one sentence on a soft fill, and the action it calls for.
 */
export function PullRequestDetailStateLine({
  sentence,
  checksFailing,
  children,
}: {
  sentence: ReactNode;
  checksFailing?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      data-pull-request-state-line
      className="mt-3 flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-fill-hover py-2 ps-3 pe-2"
    >
      <span className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-body font-strong text-ink">
        {checksFailing ? <PullRequestCheckStatusIcon status="failure" /> : null}
        <span className="min-w-0">{sentence}</span>
      </span>
      {children ? (
        <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">
          {children}
        </span>
      ) : null}
    </div>
  );
}

export function PullRequestDetailTitleRow({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("flex min-h-7 min-w-0 items-center sm:min-h-6", className)} {...props} />
  );
}

export function PullRequestDetailTabBar<Tab extends string>({
  tabs,
  value,
  onValueChange,
  onTabIntent,
  inert,
  children,
}: {
  tabs: ReadonlyArray<{ readonly value: Tab; readonly label: string }>;
  value: Tab;
  onValueChange?: (tab: Tab) => void;
  onTabIntent?: (tab: Tab) => void;
  inert?: boolean;
  children?: ReactNode;
}) {
  const gt = useGT();
  // A pointer passing over a tab is not intent; it must rest like a list row does.
  const pointerIntent = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A rest timer still pending when the bar unmounts must not read for a closed panel.
  useEffect(() => () => clearTimeout(pointerIntent.current), []);
  return (
    <nav
      className="col-span-2 flex min-w-0 flex-wrap items-center gap-2 border-t border-line px-4 py-2"
      aria-label={gt`Pull request tabs`}
      data-calm-tabs
      inert={inert}
    >
      {/* Quiet text tabs: muted words, the chosen one on the fill tint, no bar and no accent. */}
      <ToggleGroup
        className="shrink-0"
        size="segmented"
        variant="default"
        value={[value]}
        onValueChange={(next) => {
          const nextTab = tabs.find((item) => item.value === next[0])?.value;
          if (nextTab) onValueChange?.(nextTab);
        }}
      >
        {tabs.map((tab) => (
          <Toggle
            key={tab.value}
            value={tab.value}
            onPointerEnter={
              onTabIntent
                ? () => {
                    clearTimeout(pointerIntent.current);
                    pointerIntent.current = setTimeout(() => onTabIntent(tab.value), 150);
                  }
                : undefined
            }
            onPointerLeave={onTabIntent ? () => clearTimeout(pointerIntent.current) : undefined}
            onFocus={onTabIntent ? () => onTabIntent(tab.value) : undefined}
          >
            {tab.label}
          </Toggle>
        ))}
      </ToggleGroup>
      {children}
    </nav>
  );
}

export function PullRequestChecksStatusLine({
  icon,
  label,
  className,
  ...props
}: Omit<ComponentProps<"span">, "children"> & { icon: ReactNode; label: ReactNode }) {
  return (
    <span
      className={cn(
        // Beside the tabs while it fits, otherwise on a line of its own: a mark alone says too little.
        "ml-auto flex h-4 max-w-full min-w-0 shrink-0 items-center justify-end gap-x-1.5 text-xs",
        className,
      )}
      {...props}
    >
      {icon}
      <span className="truncate">{label}</span>
    </span>
  );
}
