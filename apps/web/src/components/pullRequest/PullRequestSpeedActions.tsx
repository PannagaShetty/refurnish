import { useAtomValue } from "@effect/atom-react";
import type { PullRequestAction, PullRequestSummary } from "@t3tools/contracts";
import { msg, useGT, useMessages, select } from "gt-react";
import { createContext, use, type ReactNode } from "react";
import type { ChangeRequestTerminology } from "@t3tools/client-runtime/source-control-clients";

import { useShortcutModifierState } from "~/shortcutModifierState";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { useUiStateStore } from "~/uiStateStore";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { resolvePullRequestMergeMethod } from "./pullRequestDetail.logic";
import { PullRequestGlyph } from "./pullRequestIcons";
import { pullRequestQuickActions, type EnvironmentPullRequestEntry } from "./pullRequestList.logic";
import {
  usePullRequestActionRunner,
  usePullRequestDefaultMergeMethodResolver,
} from "./usePullRequestActions";

import { changeRequestTermKind } from "./changeRequestTerm";
import { useInlineActionConfirm } from "./useInlineActionConfirm";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

type PullRequestSpeedActionEntry = Pick<
  EnvironmentPullRequestEntry,
  "environmentId" | "projectId" | "host" | "repository" | "number" | "state" | "isDraft"
> & { readonly stack?: object | undefined };

export interface PullRequestSpeedActionResult<Entry = EnvironmentPullRequestEntry> {
  readonly entry: Entry;
  readonly action: PullRequestAction;
  readonly reply?: PullRequestSummary | undefined;
}

export function PullRequestSpeedActions<Entry extends PullRequestSpeedActionEntry>({
  entry,
  hostActions,
  terminology,
  onActed,
  closing = false,
  sweeping = false,
  onCloseSweepStart,
}: {
  entry: Entry;
  hostActions: ReadonlySet<PullRequestAction>;
  terminology: ChangeRequestTerminology;
  onActed?: (result: PullRequestSpeedActionResult<Entry>) => void;
  closing?: boolean;
  sweeping?: boolean;
  onCloseSweepStart?: (entry: Entry, event: PointerEvent) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const { canWrite, actionPending, perform } = usePullRequestRowActionRunner(
    entry,
    terminology,
    onActed,
  );
  const actions = pullRequestQuickActions(entry, hostActions);
  const busy = actionPending || closing || sweeping;
  if (actions.length === 0) return null;
  return (
    <SpeedModeGroup
      busy={busy}
      pending={actionPending || closing}
      label={gt`Quick actions for ${select(
        { term: changeRequestTermKind(terminology) },
        {
          mr: "merge request",
          cr: "change request",
          other: "pull request",
        },
      )} #${{ number: entry.number }}`}
    >
      {actions.map((action) => {
        const label = resolve(ACTIONS[action].label);
        const Icon = ACTIONS[action].Icon;
        const stackTooltip =
          action === "merge" && entry.stack !== undefined
            ? gt`Open this ${select(
                { term: changeRequestTermKind(terminology) },
                {
                  mr: "merge request",
                  cr: "change request",
                  other: "pull request",
                },
              )} to merge its stack`
            : undefined;
        return (
          <SharedTooltipTrigger
            key={action}
            render={
              <Button
                variant={action === "close" ? "destructive-outline" : "outline"}
                size="xs"
                disabled={!canWrite || busy}
                aria-disabled={stackTooltip !== undefined || undefined}
                aria-description={stackTooltip}
                aria-label={resolve(ACTIONS[action].numbered({ number: entry.number }))}
                onClick={stackTooltip === undefined ? () => void perform(action) : undefined}
                onPointerDown={(event) => {
                  if (action !== "close" || !event.isPrimary || event.button !== 0) return;
                  event.stopPropagation();
                  onCloseSweepStart?.(entry, event.nativeEvent);
                }}
              />
            }
            label={
              stackTooltip ??
              (action === "close" && onCloseSweepStart
                ? gt`Close immediately, or drag across rows to close several`
                : resolve(ACTIONS[action].immediate))
            }
          >
            {busy ? <Spinner size="xs" /> : <Icon aria-hidden className="size-3" />}
            {label}
          </SharedTooltipTrigger>
        );
      })}
    </SpeedModeGroup>
  );
}

/** Runs a list row's host action with the project's merge method, as the quick actions do. */
function usePullRequestRowActionRunner<Entry extends PullRequestSpeedActionEntry>(
  entry: Entry,
  terminology: ChangeRequestTerminology,
  onActed: ((result: PullRequestSpeedActionResult<Entry>) => void) | undefined,
) {
  const resolve = useMessages();
  const canWrite = useAtomValue(
    pullRequestEnvironment.runAction.permissionAtom(entry.environmentId),
  );
  const resolveProjectDefault = usePullRequestDefaultMergeMethodResolver(
    entry.environmentId,
    entry.projectId,
  );
  const reference = {
    projectId: entry.projectId,
    host: entry.host,
    repository: entry.repository,
    number: entry.number,
  };
  const { actionPending, perform } = usePullRequestActionRunner({
    environmentId: entry.environmentId,
    reference,
    terminology,
    onSuccess: (action, reply) => onActed?.({ entry, action, reply }),
    resolveMergeMethod: (detail) => {
      const allowed = detail.capabilities.mergeMethods.filter(
        (method) => detail.mergeCapabilities[method],
      );
      if (allowed.length === 0)
        throw new Error(resolve(msg("No merge method is available for this repository.")));
      return resolvePullRequestMergeMethod(
        allowed,
        null,
        resolveProjectDefault(),
        useUiStateStore.getState().pullRequestMergeMethod,
      );
    },
  });
  return { canWrite, actionPending, perform };
}

/**
 * The one action an inbox row calls for, shown while the row is hovered or focused: Merge (asked
 * to confirm, as the detail's Merge is) for an approved pull request this host can merge from a
 * row, otherwise opening it to review or fix.
 */
export function PullRequestNeedAction<Entry extends PullRequestSpeedActionEntry>({
  entry,
  kind,
  hostActions,
  terminology,
  onActed,
  onOpen,
  busy = false,
}: {
  entry: Entry;
  kind: "fix" | "merge" | "review";
  hostActions: ReadonlySet<PullRequestAction>;
  terminology: ChangeRequestTerminology;
  onActed?: (result: PullRequestSpeedActionResult<Entry>) => void;
  onOpen: () => void;
  busy?: boolean;
}) {
  const gt = useGT();
  // Holding Shift shows the row's quick actions in this place instead.
  const speedMode = use(PullRequestSpeedModeContext);
  const { canWrite, actionPending, perform } = usePullRequestRowActionRunner(
    entry,
    terminology,
    onActed,
  );
  const confirm = useInlineActionConfirm(
    `${entry.environmentId}:${entry.host}:${entry.repository}#${entry.number}`,
  );
  const merges =
    kind === "merge" &&
    entry.stack === undefined &&
    canWrite &&
    pullRequestQuickActions(entry, hostActions).includes("merge");
  if (speedMode && !actionPending) return null;
  if (merges) {
    const armed = confirm.isArmed("merge");
    return (
      <Button
        size="sm"
        variant="default"
        data-pull-request-action-pending={actionPending}
        disabled={busy || actionPending}
        aria-label={
          armed
            ? gt`Confirm merge #${{ number: entry.number }}?`
            : gt`Merge #${{ number: entry.number }}`
        }
        {...confirm.props("merge", () => void perform("merge"))}
      >
        {actionPending ? <Spinner size="xs" /> : null}
        {armed ? gt`Confirm merge?` : gt({ context: "verb, merge a pull request" })`Merge`}
      </Button>
    );
  }
  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={
        kind === "review"
          ? gt`Review #${{ number: entry.number }}`
          : gt`Open #${{ number: entry.number }}`
      }
      onClick={onOpen}
    >
      {kind === "review" ? gt`Review` : gt({ context: "verb, open a pull request" })`Open`}
    </Button>
  );
}

/**
 * Whether Shift is held, as context rather than a row prop: a Shift press then re-renders each
 * row's action group, not the rows or their buttons, in one commit.
 */
export const PullRequestSpeedModeContext = createContext(false);

/** Tracks Shift for the quick actions below it. */
export function PullRequestSpeedModeProvider({ children }: { children: ReactNode }) {
  const modifiers = useShortcutModifierState(true);
  const speedMode =
    modifiers.shiftKey && !modifiers.metaKey && !modifiers.ctrlKey && !modifiers.altKey;
  return <PullRequestSpeedModeContext value={speedMode}>{children}</PullRequestSpeedModeContext>;
}

function SpeedModeGroup({
  busy,
  pending,
  label,
  children,
}: {
  busy: boolean;
  pending: boolean;
  label: string;
  children: ReactNode;
}) {
  const speedMode = use(PullRequestSpeedModeContext);
  return (
    <div
      className="shrink-0 items-center gap-1 pr-3"
      style={{ display: speedMode || busy ? "flex" : "none" }}
      role="group"
      aria-label={label}
      data-pull-request-action-pending={pending}
    >
      {children}
    </div>
  );
}

const ACTIONS = {
  close: {
    label: msg({ context: "verb, close a pull request" })`Close`,
    numbered: ({ number }: { number: number }) => msg`Close #${{ number }}`,
    immediate: msg("Close immediately"),
    Icon: PullRequestGlyph.closed,
  },
  merge: {
    label: msg({ context: "verb, merge a pull request" })`Merge`,
    numbered: ({ number }: { number: number }) => msg`Merge #${{ number }}`,
    immediate: msg("Merge immediately"),
    Icon: PullRequestGlyph.merged,
  },
  ready: {
    label: msg("Ready for review"),
    numbered: ({ number }: { number: number }) => msg`Ready for review #${{ number }}`,
    immediate: msg("Ready for review immediately"),
    Icon: PullRequestGlyph.pullRequest,
  },
  reopen: {
    label: msg("Reopen"),
    numbered: ({ number }: { number: number }) => msg`Reopen #${{ number }}`,
    immediate: msg("Reopen immediately"),
    Icon: PullRequestGlyph.reopen,
  },
} as const;
