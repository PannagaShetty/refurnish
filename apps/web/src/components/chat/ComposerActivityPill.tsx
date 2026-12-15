import { toServerClock } from "@t3tools/client-runtime/clock";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import {
  promptTitle,
  waitingOnSubagentsLabel,
} from "@t3tools/client-runtime/state/subagentRuntime";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import { turnChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { deriveThreadSubagentsOverview } from "@t3tools/client-runtime/state/thread-subagents";
import { isCompleteTurnItemRow } from "@t3tools/client-runtime/state/threads";
import { turnItemIsWorkspacePreparation } from "@t3tools/client-runtime/state/turn-item-presentation";
import type { EnvironmentId, RunId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import {
  ArrowDownIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  FileDiffIcon,
  LoaderIcon,
  MessageCircleQuestionMarkIcon,
} from "lucide-react";
import { type ComponentProps, useLayoutEffect, useRef, useState } from "react";
import { observeResize } from "~/lib/observeResize";
import { tickTextContent } from "~/lib/tickTextContent";
import { cn } from "~/lib/utils";
import { projectedWorkEntry } from "~/session-logic";
import { useHiddenThreadKeys } from "~/state/entities";
import { Spinner } from "../ui/spinner";
import { ThreadNow, type ThreadNowItem } from "./ThreadNow";
import { AgentElapsed } from "./AgentElapsed";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { ComposerDictationLevel } from "./ComposerSpeechButton";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { toSubagentElapsedInput } from "./threadSubagentsPanel.logic";
import { stepLabel } from "./turnDetailAnnouncement";
import "./ComposerActivityPill.css";

export interface ComposerActivity {
  environmentId: EnvironmentId;
  agents: Parameters<typeof deriveThreadSubagentsOverview>[0] | null;
  runId: RunId | null;
  work: ThreadNowItem | null;
  attention: ThreadNowItem | null;
  startup: string | null;
  working: boolean;
  compacting: boolean;
  startedAt: string | null;
  completedAt: string | null;
  items: readonly ThreadStructureVisibleTurnItem[];
  workspaceRoot: string | undefined;
  checkpoints: readonly ThreadCheckpointSummary[];
  onAgents: () => void;
  onChanges: (() => void) | undefined;
  scroll: { summary: string | null; onClick: () => void } | null;
}

const minutes = new Intl.NumberFormat(undefined, {
  style: "unit",
  unit: "minute",
  unitDisplay: "long",
});
const seconds = new Intl.NumberFormat(undefined, {
  style: "unit",
  unit: "second",
  unitDisplay: "long",
});
const durationParts = new Intl.ListFormat(undefined, { type: "conjunction", style: "long" });

function elapsed(start: number, now: number) {
  const time = Math.max(0, Math.floor((now - start) / 1000));
  if (time < 60) return seconds.format(time);
  const mins = minutes.format(Math.floor(time / 60));
  return time % 60 ? durationParts.format([mins, seconds.format(time % 60)]) : mins;
}

function Diff({ totals }: { totals: ReturnType<typeof turnChanges>["totals"] }) {
  return (
    <span className="flex shrink-0 gap-1 tabular-nums" dir="ltr">
      <span className="text-success">+{totals.additions}</span>
      <span className="text-destructive">−{totals.deletions}</span>
    </span>
  );
}

// Measure the natural content, never the animated frame. Its bottom stays pinned to the composer.
function measurePill(content: HTMLDivElement | null) {
  const frame = content?.parentElement;
  if (!content || !frame) return;
  const measure = () => {
    frame.style.width = content.offsetWidth + "px";
    frame.style.height = content.offsetHeight + "px";
  };
  measure();
  return observeResize(content, measure);
}

export function ComposerActivityPill({
  activity,
  question,
  voice,
}: {
  activity: ComposerActivity | undefined;
  question: ComponentProps<typeof ComposerPendingUserInputPanel> | null;
  voice: { ownerKey: string; live: boolean } | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const hidden = useHiddenThreadKeys();
  const source = activity?.agents;
  const runId = activity?.runId;
  const agents = source
    ? deriveThreadSubagentsOverview({
        ...source,
        resolve: m,
        isThreadHidden: (threadId) =>
          hidden.has(threadKey({ environmentId: activity.environmentId, threadId })),
      }).rows.filter(
        (row) =>
          row.active ||
          (row.subagent &&
            (runId != null || source.projection?.runs.length === 0) &&
            row.subagent.runId === runId),
      )
    : [];
  const attention = activity?.attention ?? null;
  const work = activity?.work ?? null;
  const status = attention ?? work;
  const runningAgents = agents.filter((row) => row.active).length;
  const working = activity?.working || activity?.compacting || runningAgents > 0 || !!status;
  const scroll = activity?.scroll;
  const checkpoint = activity?.checkpoints.findLast(
    (entry) => entry.runId === runId && entry.status !== "stale",
  );
  const changes = checkpoint ? turnChanges(checkpoint) : null;
  const totals = changes?.totals.count ? changes.totals : null;
  const request = question?.pendingUserInputs[0];
  const questionId = request && question ? request.requestId + "-" + question.questionIndex : null;
  const key = questionId ?? attention?.id ?? runId ?? "active";
  const [toggle, setToggle] = useState<{ key: string; open: boolean } | null>(null);
  const expanded = toggle?.key === key ? toggle.open : !!questionId || !!attention;
  const detail = !!question || !!status || agents.length > 0 || !!totals;
  const open = expanded && detail && (!voice || (!!attention && !question));
  // Only celebrate a turn observed live. Opening old threads must not resurface old results.
  const liveRun = useRef<RunId | null>(null);
  const [recent, setRecent] = useState<RunId | null>(null);
  const completed = activity?.completedAt;
  const dictating = voice !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the timer retires a finished turn after its last live event
  useLayoutEffect(() => {
    if (working && runId) liveRun.current = runId;
    if (working || !runId || !completed || liveRun.current !== runId) return;
    setRecent(runId);
    if (open || questionId || dictating) return;
    const timer = window.setTimeout(() => {
      liveRun.current = null;
      setRecent(null);
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [working, runId, completed, open, questionId, dictating]);
  const done = !!runId && recent === runId && !working && !!completed;
  if (!voice && !question && !working && !done && !scroll) return null;
  const current =
    working && runId
      ? activity?.items.findLast(({ item }) => item.runId === runId && item.status === "running")
      : null;
  const task = activity?.compacting
    ? gt`Compacting context`
    : current?.item.type === "subagent"
      ? null
      : current?.item.type === "reasoning"
        ? gt`Thinking`
        : current?.item.type === "assistant_message"
          ? gt`Writing`
          : current &&
              isCompleteTurnItemRow(current) &&
              !turnItemIsWorkspacePreparation(current.item)
            ? stepLabel(
                projectedWorkEntry(current, m),
                activity?.workspaceRoot,
                !!activity?.workspaceRoot?.includes("\\"),
                m,
              )
            : null;
  const started = activity?.startedAt ? Date.parse(activity.startedAt) : NaN;
  const fileLabel =
    totals?.count === 1 ? gt`1 file changed` : gt`${{ count: totals?.count ?? 0 }} files changed`;
  const label = question
    ? gt`Question waiting`
    : done
      ? totals
        ? fileLabel
        : gt`Done`
      : (attention?.title ??
        (work?.id.startsWith("run-stop:") ? work.title : null) ??
        (activity?.working && current?.item.type !== "reasoning" ? task || null : null) ??
        work?.title ??
        activity?.startup ??
        (task ||
          (runningAgents > 0
            ? waitingOnSubagentsLabel(runningAgents, m)
            : runId
              ? gt`Thinking`
              : gt`Working`)));
  const summary = !!question || working || done;
  const prompt = question && request?.questions[question.questionIndex];
  const compactQuestion =
    prompt &&
    prompt.question.length <= 94 &&
    prompt.options.every((o) => o.label.length <= 22 && !o.preview && !o.description);
  const scrollTitle = [gt`Scroll to end`, scroll?.summary].filter(Boolean).join(" · ");
  return (
    <div
      data-activity="anchor"
      data-reserve-space={summary || !!voice || undefined}
      data-chat-composer-dictation-pill={voice ? "true" : undefined}
    >
      <div data-activity="frame" data-expanded={open}>
        <div
          ref={measurePill}
          data-activity="inner"
          style={{
            width: open
              ? status || (question && !compactQuestion)
                ? "min(460px,100cqi)"
                : "min(308px,100cqi)"
              : "max-content",
          }}
        >
          {question ? (
            <div hidden={!open} data-activity="question">
              <ComposerPendingUserInputPanel {...question} pillCollapsed={!open} />
            </div>
          ) : open ? (
            <div data-activity="details">
              <ThreadNow attention={attention} work={work} goal={null} />
              {totals && (
                <button
                  type="button"
                  data-activity="row"
                  disabled={!activity?.onChanges}
                  onClick={activity?.onChanges}
                >
                  <FileDiffIcon />
                  <span className="truncate">
                    {totals.count === 1 ? (changes?.rootFiles[0]?.path ?? fileLabel) : fileLabel}
                  </span>
                  <span className="ms-auto">
                    <Diff totals={totals} />
                  </span>
                </button>
              )}
              {agents.slice(0, agents.length > 4 ? 3 : 4).map((row) => {
                const agent = row.subagent;
                const title = formatSubagentDisplayTitle(
                  row.workflowGroup?.workflow.workflowName ||
                    row.childShell?.title?.trim() ||
                    agent?.title?.trim() ||
                    (agent?.prompt.trim() && promptTitle(agent.prompt)) ||
                    gt`Subagent`,
                );
                return (
                  <button
                    key={row.key}
                    type="button"
                    data-activity="row"
                    onClick={activity?.onAgents}
                  >
                    {agent?.driver ? (
                      <ProviderInstanceIcon
                        driverKind={agent.driver}
                        displayName={agent.driver}
                        showBadge={false}
                        size="compact"
                      />
                    ) : (
                      <BotIcon />
                    )}
                    <span className="truncate">{title}</span>
                    <span className="ms-auto shrink-0 text-2xs text-muted-foreground">
                      <AgentElapsed agent={toSubagentElapsedInput(row)} />
                    </span>
                    {row.active ? (
                      <Spinner size="xs" />
                    ) : row.status === "completed" ? (
                      <CheckIcon />
                    ) : (
                      <CircleAlertIcon aria-label={row.status} />
                    )}
                  </button>
                );
              })}
              {agents.length > 4 && (
                <button
                  type="button"
                  data-activity="row"
                  className="text-muted-foreground"
                  onClick={activity?.onAgents}
                >{gt`View all ${{ count: agents.length }} agents`}</button>
              )}
            </div>
          ) : null}
          <div data-activity="summary">
            {voice ? (
              <span className={cn("flex min-w-0 items-center gap-2", !voice.live && "px-2")}>
                {voice.live ? (
                  <ComposerDictationLevel size="activity" {...voice} />
                ) : (
                  <>
                    <LoaderIcon aria-hidden className="motion-safe:animate-spin" />
                    {gt`Transcribing…`}
                  </>
                )}
              </span>
            ) : summary ? (
              <button
                type="button"
                data-activity="main"
                disabled={!detail}
                aria-expanded={detail ? open : undefined}
                data-pending-user-input-toggle={
                  question ? (open ? "expanded" : "collapsed") : undefined
                }
                onClick={() => setToggle({ key, open: !open })}
              >
                {question ? (
                  <MessageCircleQuestionMarkIcon className="text-warning" />
                ) : done ? (
                  <CheckIcon className="text-success" />
                ) : attention ? (
                  attention.icon
                ) : (
                  <span aria-hidden data-activity="spark">
                    {Array.from({ length: 10 }, (_, i) => (
                      <i
                        key={i}
                        style={{ transform: `rotate(${i * 36}deg)`, opacity: 0.22 + i * 0.086 }}
                      />
                    ))}
                  </span>
                )}
                <span aria-live={attention ? "polite" : undefined} className="max-w-72 truncate">
                  {label}
                </span>
                {!question &&
                  (done && totals ? (
                    <Diff totals={totals} />
                  ) : working && activity && Number.isFinite(started) ? (
                    <span
                      data-activity="elapsed"
                      className="truncate text-muted-foreground tabular-nums"
                      ref={tickTextContent(
                        (now) => elapsed(started, toServerClock(activity.environmentId, now)),
                        true,
                      )}
                    />
                  ) : null)}
                {detail && (
                  <ChevronUpIcon className={cn("text-muted-foreground", open && "rotate-180")} />
                )}
              </button>
            ) : null}
            {scroll && (
              <button
                type="button"
                aria-label={scrollTitle}
                data-scroll-to-end="true"
                onPointerDown={(event) => event.preventDefault()}
                onClick={scroll.onClick}
                data-activity={voice || summary ? "arrow" : "main"}
              >
                {voice || summary ? (
                  <ArrowDownIcon />
                ) : (
                  <>
                    <ChevronDownIcon />
                    <span className="truncate">{scrollTitle}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
