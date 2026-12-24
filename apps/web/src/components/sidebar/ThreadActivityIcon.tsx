import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { TerminalIcon } from "~/classicIcons";
import { mSource, msg, part, plural, useMessages } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";
import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export type ThreadActivityKind = "subagent" | "working" | "command" | "idle";

export type ThreadActivity =
  | {
      readonly kind: "subagent";
      readonly reason: "subagents";
      readonly count: number;
      readonly working: boolean;
    }
  | {
      readonly kind: "subagent";
      readonly reason: "thread_wait";
    }
  | {
      readonly kind: "working";
    }
  | {
      readonly kind: "command";
      readonly awaited: boolean;
      readonly detail: string | null;
    }
  | {
      readonly kind: "idle";
    };

export type ThreadActivityInput = Pick<
  EnvironmentThreadShell,
  "runningSubagentCount" | "blockedOnThreadWait" | "runtime" | "pendingBackgroundTasks"
>;

export function resolveThreadActivity(
  thread: ThreadActivityInput,
  status: ThreadListStatus,
): ThreadActivity {
  const pendingSubagents = thread.pendingBackgroundTasks.filter(
    (task) => task.kind === "subagent",
  ).length;
  const subagentCount = Math.max(thread.runningSubagentCount ?? 0, pendingSubagents);
  const isWorking = status === "preparing" || status === "working";
  if (subagentCount > 0) {
    return {
      kind: "subagent",
      reason: "subagents",
      count: subagentCount,
      working: isWorking,
    };
  }
  if (thread.blockedOnThreadWait === true && thread.runtime?.status === "running") {
    return { kind: "subagent", reason: "thread_wait" };
  }
  if (isWorking) {
    return { kind: "working" };
  }
  let commandTask: (typeof thread.pendingBackgroundTasks)[number] | null = null;
  for (const task of thread.pendingBackgroundTasks) {
    if (task.kind === "subagent") continue;
    if (task.awaited === true) {
      commandTask = task;
      break;
    }
    commandTask ??= task;
  }
  if (commandTask !== null) {
    const detail = commandTask.description?.trim() || commandTask.command?.trim() || null;
    return {
      kind: "command",
      awaited: commandTask.awaited === true,
      detail,
    };
  }
  return { kind: "idle" };
}

/**
 * Whether the state is worth drawing beside a row's own status label. A thread that asks for the
 * user, failed or lost its connection has nothing running, but it is not idle either.
 */
export function showsThreadActivityBesideStatus(
  activity: ThreadActivity,
  status: ThreadListStatus,
): boolean {
  return activity.kind !== "idle" || status === "ready" || status === "waiting";
}

export function resolveThreadActivityLabel(
  activity: ThreadActivity,
  resolve: MessageResolver = mSource,
): string {
  switch (activity.kind) {
    case "subagent": {
      if (activity.reason === "thread_wait") {
        return resolve(msg`Waiting for another thread`);
      }
      const count = activity.count;
      return activity.working
        ? resolve(
            msg`${plural(
              { count },
              {
                one: part`Working, ${{ count }} subagent running`,
                other: part`Working, ${{ count }} subagents running`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count },
              {
                one: part`Waiting for ${{ count }} subagent`,
                other: part`Waiting for ${{ count }} subagents`,
              },
            )}`,
          );
    }
    case "working":
      return resolve(msg({ context: "thread status" })`Working`);
    case "command": {
      const detail = activity.detail;
      if (activity.awaited) {
        return detail !== null
          ? resolve(msg`Waiting for a background command: ${{ detail }}`)
          : resolve(msg`Waiting for a background command`);
      }
      return detail !== null
        ? resolve(msg`Background command running: ${{ detail }}`)
        : resolve(msg`Background command running`);
    }
    case "idle":
      return resolve(msg({ context: "thread status" })`Idle`);
  }
}

export function resolveThreadActivityStatusLabel(
  input: {
    readonly activity: ThreadActivity;
    readonly status: ThreadListStatus;
    readonly baseStatusLabel: string | null;
  },
  resolve: MessageResolver = mSource,
): string | null {
  if (input.activity.kind !== "subagent" && input.activity.kind !== "command") {
    return input.baseStatusLabel;
  }
  const activityLabel = resolveThreadActivityLabel(input.activity, resolve);
  if (
    input.status === "preparing" ||
    input.status === "working" ||
    input.status === "waiting" ||
    input.baseStatusLabel === null
  ) {
    return activityLabel;
  }
  return [input.baseStatusLabel, activityLabel].join(", ");
}

function WorkingArcIcon(props: { className?: string | undefined }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      aria-hidden
      className={props.className}
    >
      <path d="M8 2.25A5.75 5.75 0 1 1 2.25 8" />
    </svg>
  );
}

/** The app's own bot glyph is drawn as a person, which does not read as a subagent here. */
function RobotIcon(props: { className?: string | undefined }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={props.className}
    >
      <rect x="2.75" y="5" width="10.5" height="8.75" rx="2.25" />
      <path d="M8 5V2.25M.75 8.5v2M15.25 8.5v2M6 8.5v1.75M10 8.5v1.75" />
      <circle cx="8" cy="1.75" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IdleMoonIcon(props: { className?: string | undefined }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={props.className}
    >
      <path d="M8 2.25a4.1 4.1 0 0 0 5.75 5.75A5.75 5.75 0 1 1 8 2.25Z" />
    </svg>
  );
}

const ACTIVITY_TONE_CLASS_NAME: Record<ThreadActivityKind, string> = {
  working: "animate-spin text-info-foreground motion-reduce:animate-none",
  subagent: "text-violet-600 dark:text-violet-300",
  command: "text-teal-600 dark:text-teal-300",
  idle: "text-muted-foreground/55",
};

export function ThreadActivityIcon(props: {
  activity: ThreadActivity;
  tooltipDisabled?: boolean | undefined;
  side?: "top" | "bottom" | "left" | "right" | undefined;
  className?: string | undefined;
}) {
  const messages = useMessages();
  const label = resolveThreadActivityLabel(props.activity, messages);
  const iconClassName = cn("size-3.5 shrink-0", ACTIVITY_TONE_CLASS_NAME[props.activity.kind]);
  const glyph =
    props.activity.kind === "working" ? (
      <WorkingArcIcon className={iconClassName} />
    ) : props.activity.kind === "subagent" ? (
      <RobotIcon className={iconClassName} />
    ) : props.activity.kind === "command" ? (
      <TerminalIcon aria-hidden className={iconClassName} />
    ) : (
      <IdleMoonIcon className={iconClassName} />
    );
  return (
    <SharedTooltipTrigger
      render={
        <span
          data-thread-activity={props.activity.kind}
          className={cn("inline-flex shrink-0 items-center justify-center", props.className)}
        />
      }
      label={label}
      side={props.side}
      disabled={props.tooltipDisabled}
    >
      {glyph}
    </SharedTooltipTrigger>
  );
}
