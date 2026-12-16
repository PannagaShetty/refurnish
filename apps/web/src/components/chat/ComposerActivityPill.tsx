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
import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import type { EnvironmentId, RunId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import {
  ArrowDownIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  FileDiffIcon,
  MessageCircleQuestionMarkIcon,
  TerminalIcon,
  ShieldIcon,
  ActivityIcon,
} from "~/classicIcons";
import { type ComponentProps, useEffect, useLayoutEffect, useRef, useState } from "react";
import { observeResize } from "~/lib/observeResize";
import { tickTextContent } from "~/lib/tickTextContent";
import { projectedWorkEntry } from "~/session-logic";
import { useHiddenThreadKeys } from "~/state/entities";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { approvalTitle, PendingApprovalCard } from "./TimelinePendingApprovalRow";
import { ThreadNow, type ThreadNowItem } from "./ThreadNow";
import { AgentElapsed } from "./AgentElapsed";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { ComposerDictationLevel } from "./ComposerSpeechButton";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import {
  ComposerThreadRequestView,
  ComposerThreadRequestIcon,
  composerThreadRequestLabel,
} from "./ComposerThreadRequest";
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

function ActivitySpinner() {
  return (
    <span aria-hidden data-activity="spark">
      {Array.from({ length: 10 }, (_, i) => (
        <i key={i} style={{ transform: `rotate(${i * 36}deg)`, opacity: 0.22 + i * 0.086 }} />
      ))}
    </span>
  );
}

// Keyed by turn and label so a new tool burst always starts quietly.
function SustainedStep({ step, fallback }: { step: string; fallback: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish only steps that outlast the dwell time
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 1500);
    return () => window.clearTimeout(timer);
  }, []);
  return ready ? <span data-activity="step">{step}</span> : fallback;
}

function ActivityTime({ start, environmentId }: { start: number; environmentId: EnvironmentId }) {
  const m = useMessages();
  return (
    <span
      data-activity="elapsed"
      className="truncate text-muted-foreground tabular-nums"
      ref={tickTextContent((now) => {
        const duration = Math.max(
          0,
          Math.floor((toServerClock(environmentId, now) - start) / 1000),
        );
        return duration === 0 ? "0s" : formatDuration(duration * 1000, m);
      }, true)}
    />
  );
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
  approval: approvalRequest,
  question: questionRequest,
  card = null,
  voice: voiceInput,
  parked = false,
}: {
  activity: ComposerActivity | undefined;
  approval: ComponentProps<typeof PendingApprovalCard> | null;
  question: ComponentProps<typeof ComposerPendingUserInputPanel> | null;
  /** A request this viewer can answer here; the timeline leaves it to the pill. */
  card?: ComponentProps<typeof ComposerThreadRequestView> | null;
  voice: { ownerKey: string; live: boolean } | null;
  /** Hidden while the composer menu covers it, but still mounted to preserve partially filled requests. */
  parked?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const voice = parked ? null : voiceInput;
  // One request shows at a time. A question or approval keeps its place when a card arrives;
  // focusing the card keeps it in front. The other stays one click away.
  const [cardPick, setCardPick] = useState<{ id: string; view: "card" | "other" } | null>(null);
  const other = questionRequest ?? approvalRequest;
  const cardView = card
    ? cardPick?.id === card.request.key
      ? cardPick.view
      : other
        ? "other"
        : "card"
    : null;
  const cardShown = card && (cardView === "card" || !other) ? card : null;
  const pickCard = (view: "card" | "other") => {
    if (card && (cardPick?.id !== card.request.key || cardPick.view !== view)) {
      setCardPick({ id: card.request.key, view });
    }
  };
  const question = cardShown ? null : questionRequest;
  const approval = cardShown ? null : approvalRequest;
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
  const working =
    !!approval || activity?.working || activity?.compacting || runningAgents > 0 || !!status;
  const scroll = activity?.scroll;
  const checkpoint = activity?.checkpoints.findLast(
    (entry) => entry.runId === runId && entry.status !== "stale",
  );
  const changes = checkpoint ? turnChanges(checkpoint) : null;
  const totals = changes?.totals.count ? changes.totals : null;
  const request = question?.pendingUserInputs[0];
  const questionId = request && question ? request.requestId + "-" + question.questionIndex : null;
  const key =
    questionId ??
    cardShown?.request.key ??
    approval?.approval.requestId ??
    attention?.id ??
    runId ??
    "active";
  const [toggle, setToggle] = useState<{ key: string; open: boolean } | null>(null);
  // Switching between a card and an approval keeps the pill open.
  const expanded =
    toggle?.key === key
      ? toggle.open
      : !!questionId || !!cardShown || !!attention || (!!approval && !!card);
  const background = work?.background;
  const current =
    activity?.working && runId
      ? activity.items.findLast(({ item }) => item.runId === runId && item.status === "running")
      : null;
  const command =
    current?.item.type === "command_execution" &&
    !turnItemIsWorkspacePreparation(current.item) &&
    !activity?.compacting
      ? commandDisplayText(current.item.input)
      : null;
  const task = activity?.compacting
    ? gt`Compacting context`
    : command
      ? gt`Working`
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
  // Keep short tool bursts in details. Only promote a step that has stayed put.
  const step =
    activity?.working &&
    !command &&
    !activity.compacting &&
    !approval &&
    !attention &&
    !question &&
    !cardShown
      ? (task ?? (current ? null : activity.startup))
      : null;
  const detail =
    !!approval ||
    !!cardShown ||
    !!step ||
    !!question ||
    !!status ||
    !!command ||
    agents.length > 0 ||
    !!totals;
  const open =
    !parked && expanded && detail && (!voice || (!!attention && !question && !cardShown));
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
  const done =
    (!!totals || agents.length > 0) && !!runId && recent === runId && !working && !!completed;

  // An older shell can outlive its turn. Its age must never label a new turn.
  const foreground = activity?.working || activity?.compacting;
  const backgroundOnly = !foreground && !attention && !!background;
  const started = backgroundOnly
    ? background.startedAtMs
    : activity?.startedAt && foreground
      ? Date.parse(activity.startedAt)
      : null;
  const fallback =
    runningAgents > 0 && !current ? waitingOnSubagentsLabel(runningAgents, m) : gt`Working`;
  const fileLabel =
    totals?.count === 1 ? gt`1 file changed` : gt`${{ count: totals?.count ?? 0 }} files changed`;
  const label = cardShown
    ? composerThreadRequestLabel(cardShown.request, m)
    : question
      ? gt`Question waiting`
      : done
        ? totals
          ? fileLabel
          : agents.length === 1
            ? gt`1 agent`
            : gt`${{ count: agents.length }} agents`
        : ((approval ? m(approvalTitle(approval.approval)) : null) ??
          attention?.title ??
          (background ? null : work?.title) ??
          (activity?.compacting ? task : null) ??
          (backgroundOnly ? background.summary : fallback));
  const summary = !!question || !!cardShown || working || done;
  const prompt = question && request?.questions[question.questionIndex];
  const compactQuestion =
    prompt &&
    prompt.question.length <= 94 &&
    prompt.options.every((o) => o.label.length <= 22 && !o.preview && !o.description);
  const paired = !!voice || !!summary;
  const visible = paired || !!scroll;
  const scrollTitle = [gt`Scroll to end`, scroll?.summary].filter(Boolean).join(" · ");
  return (
    <div
      data-activity="anchor"
      data-reserve-space={(!parked && (summary || !!voice)) || undefined}
      data-chat-composer-dictation-pill={voice ? "true" : undefined}
      style={parked ? { display: "none" } : undefined}
    >
      <div data-activity="frame" data-expanded={open} inert={!visible || parked}>
        <div
          ref={measurePill}
          data-activity="inner"
          style={{
            width: open
              ? approval || attention || cardShown || (question && !compactQuestion)
                ? "min(460px,100cqi)"
                : background || command
                  ? "min(352px,100cqi)"
                  : "min(308px,100cqi)"
              : "max-content",
          }}
        >
          {card && (
            // Mounted while hidden, so a collapsed pill or a question in front keeps what was typed.
            <div
              key={card.request.key}
              hidden={!open || !cardShown}
              data-activity="question"
              onFocus={() => pickCard("card")}
            >
              <ComposerThreadRequestView {...card} />
            </div>
          )}
          {questionRequest ? (
            <div hidden={!open || !!cardShown} data-activity="question">
              <ComposerPendingUserInputPanel
                {...questionRequest}
                pillCollapsed={!open || !!cardShown}
              />
            </div>
          ) : approval && open ? (
            <div data-activity="question">
              <PendingApprovalCard {...approval} inPill />
            </div>
          ) : open && !cardShown ? (
            <div data-activity="details">
              <ThreadNow attention={attention} work={background ? null : work} goal={null} />
              {step && (
                <div data-activity="command">
                  <ActivityIcon aria-hidden />
                  <span className="truncate">{step}</span>
                </div>
              )}
              {command && command !== background?.preview && (
                <div data-activity="command">
                  <TerminalIcon aria-hidden />
                  <SharedTooltipTrigger
                    render={
                      <code dir="ltr" className="truncate">
                        {command}
                      </code>
                    }
                    label={
                      <code className="line-clamp-6 whitespace-pre-wrap wrap-anywhere">
                        {command}
                      </code>
                    }
                  />
                </div>
              )}
              {background && (
                <div data-activity="background">
                  <div data-activity="process">
                    {work?.icon}
                    <span className="truncate font-medium">{gt`Background`}</span>
                    {!backgroundOnly && background.startedAtMs !== null && activity && (
                      <ActivityTime
                        start={background.startedAtMs}
                        environmentId={activity.environmentId}
                      />
                    )}
                    <span data-activity="controls">{background.controls}</span>
                  </div>
                  <div data-activity="command">
                    {background.command ? (
                      <code dir="ltr" className="truncate">
                        {background.preview}
                      </code>
                    ) : (
                      <span className="truncate">{background.preview}</span>
                    )}
                  </div>
                </div>
              )}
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
          {open && card && other && (
            <div data-activity="details">
              <button
                type="button"
                data-activity="row"
                onClick={() => pickCard(cardShown ? "other" : "card")}
              >
                {!cardShown ? (
                  <ComposerThreadRequestIcon request={card.request} />
                ) : questionRequest ? (
                  <MessageCircleQuestionMarkIcon />
                ) : (
                  <ShieldIcon />
                )}
                <span className="truncate">
                  {!cardShown
                    ? composerThreadRequestLabel(card.request, m)
                    : questionRequest
                      ? gt`Question waiting`
                      : approvalRequest
                        ? m(approvalTitle(approvalRequest.approval))
                        : null}
                </span>
              </button>
            </div>
          )}
          <div data-activity="summary" data-paired={paired && !!scroll ? "" : undefined}>
            {voice ? (
              voice.live ? (
                <span data-activity="dictation" className="flex min-w-0 items-center">
                  {activity?.working && <ActivitySpinner />}
                  <ComposerDictationLevel size="activity" {...voice} />
                </span>
              ) : (
                <span data-activity="main">
                  <ActivitySpinner />
                  <span className="truncate">{gt`Transcribing…`}</span>
                </span>
              )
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
                {cardShown ? (
                  <ComposerThreadRequestIcon request={cardShown.request} className="text-warning" />
                ) : question ? (
                  <MessageCircleQuestionMarkIcon className="text-warning" />
                ) : done ? (
                  totals ? (
                    <FileDiffIcon />
                  ) : (
                    <BotIcon />
                  )
                ) : approval ? (
                  <ShieldIcon className="text-warning" />
                ) : attention ? (
                  attention.icon
                ) : (
                  <ActivitySpinner />
                )}
                <span
                  key={typeof label === "string" ? label : status?.id}
                  aria-live={attention || approval || cardShown ? "polite" : undefined}
                  className="max-w-72 truncate"
                >
                  {step && !open && label === fallback ? (
                    <SustainedStep key={runId + ":" + step} step={step} fallback={fallback} />
                  ) : (
                    label
                  )}
                </span>
                {!question &&
                  !cardShown &&
                  (done && totals ? (
                    <Diff totals={totals} />
                  ) : working &&
                    !approval &&
                    activity &&
                    started !== null &&
                    Number.isFinite(started) ? (
                    <ActivityTime start={started} environmentId={activity.environmentId} />
                  ) : null)}
              </button>
            ) : (
              <button
                type="button"
                aria-label={scrollTitle}
                data-scroll-to-end={scroll ? "true" : undefined}
                disabled={!scroll}
                onPointerDown={(event) => event.preventDefault()}
                onClick={scroll?.onClick}
                data-activity="main"
              >
                <ChevronDownIcon />
                <span className="truncate">{scrollTitle}</span>
              </button>
            )}
          </div>
        </div>
        {paired && (
          <button
            type="button"
            aria-label={scrollTitle}
            data-scroll-to-end={scroll ? "true" : undefined}
            aria-hidden={!scroll}
            disabled={!scroll}
            onPointerDown={(event) => event.preventDefault()}
            onClick={scroll?.onClick}
            data-activity="arrow"
          >
            <ArrowDownIcon />
          </button>
        )}
      </div>
    </div>
  );
}
