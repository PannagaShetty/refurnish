import { useAtomValue } from "@effect/atom-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { useSyncExternalStore } from "react";
import { CircleArrowUpIcon, TriangleAlertIcon } from "~/classicIcons";

import type { MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import { useDesktopUpdateState } from "~/state/desktopUpdate";
import { environmentIdsKey } from "~/state/environmentAtomList";
import { environmentUpdateStatesAtom } from "~/state/server";
import { useServerUpdate } from "../ServerUpdateAction";
import {
  getDesktopUpdateDownloadedVersion,
  resolveDesktopUpdateButtonAction,
} from "../desktopUpdate.logic";
import { Button, InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Spinner } from "../ui/spinner";
import { SidebarNoticeRow } from "./SidebarNoticeRow";
import { installLocalUpdate } from "./SidebarUpdatePill";
import {
  describeUpdateRun,
  formatUpdateElapsed,
  RUN_STATUS_LABELS,
  resolveRestoredRetry,
  resolveUpdateRunMachineStatus,
  type UpdateEverythingMachine,
  type UpdateEverythingRun,
  type UpdateRunLocalState,
  type UpdateRunMachineView,
} from "./updateEverything.logic";
import {
  clearSavedUpdateEverythingResult,
  dismissSettledUpdateRunMachines,
  postponeUpdateRestart,
  retryFailedUpdateRunServers,
  saveUpdateEverythingResult,
} from "./updateEverythingRun";
import { useUpdateEverything } from "./useUpdateEverything";

function useNow(intervalMs: number | null): number {
  const step = intervalMs ?? 60_000;
  const subscribe = (onChange: () => void) => {
    if (intervalMs === null) return () => {};
    const timer = setInterval(onChange, intervalMs);
    return () => clearInterval(timer);
  };
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / step) * step);
}

function useUpdateRunMachineViews(
  run: UpdateEverythingRun,
  current: ReadonlyArray<UpdateEverythingMachine>,
): ReadonlyArray<UpdateRunMachineView> {
  const m = useMessages();
  const updateStates = useAtomValue(
    environmentUpdateStatesAtom(
      environmentIdsKey(run.machines.map(({ environmentId }) => environmentId)),
    ),
  );
  return run.machines.map((machine, index) => ({
    machine,
    status: resolveUpdateRunMachineStatus(machine, run.phase, updateStates[index]!),
    restoredRetry: resolveRestoredRetry(machine, current, m),
  }));
}

function restartSecondsLeft(run: UpdateEverythingRun, now: number): number | null {
  return run.phase === "countdown" && run.restartAt !== null
    ? Math.max(0, Math.ceil((run.restartAt - now) / 1000))
    : null;
}

function localStatusLabel(
  run: UpdateEverythingRun,
  local: UpdateRunLocalState,
  now: number,
  resolve: MessageResolver,
) {
  const seconds = restartSecondsLeft(run, now);
  if (seconds !== null) return resolve(msg`restarts in ${{ seconds }}s`);
  if (run.phase === "installing") return resolve(msg("restarting"));
  if (local?.status === "downloading") {
    return local.percent === null
      ? resolve(msg("downloading"))
      : resolve(msg`downloading ${{ percent: Math.floor(local.percent) }}%`);
  }
  return resolve(msg("restarts after the servers"));
}

/** The "update everything" run: its progress, countdown, slow machines and failures. */
export function SidebarUpdateRunNotice({ run }: { readonly run: UpdateEverythingRun }) {
  const state = useDesktopUpdateState();
  const localUpdateVersion =
    state && resolveDesktopUpdateButtonAction(state) === "install"
      ? getDesktopUpdateDownloadedVersion(state)
      : null;
  // Every server as it is now, to rebuild the retry of a row restored after a relaunch.
  const { machines: current } = useUpdateEverything(localUpdateVersion);
  const machines = useUpdateRunMachineViews(run, current);
  const local: UpdateRunLocalState =
    run.localVersion === null
      ? null
      : state?.status === "downloading"
        ? { status: "downloading", percent: state.downloadPercent }
        : { status: "waiting" };
  const hasActiveMachine = machines.some(
    ({ status }) => status !== "done" && status !== "failed" && status !== "waiting",
  );
  const now = useNow(run.phase === "countdown" ? 1_000 : hasActiveMachine ? 30_000 : null);
  const gt = useGT();
  const m = useMessages();
  const view = describeUpdateRun(run, machines, local, now, m);
  const updateServer = useServerUpdate();
  const failed = machines.some(({ status }) => status === "failed");
  const settled = !hasActiveMachine && run.localVersion === null;
  const bridge = window.desktopBridge;

  const actionLabel =
    view.action === "later" ? gt`Later` : view.action === "retry" ? gt`Retry` : gt`Dismiss`;
  const runAction = () => {
    if (view.action === "later") postponeUpdateRestart();
    else if (view.action === "retry") {
      retryFailedUpdateRunServers(
        updateServer,
        new Map(
          machines.flatMap(({ machine, restoredRetry }) =>
            restoredRetry === null ? [] : [[machine.environmentId, restoredRetry] as const],
          ),
        ),
        m,
      );
    } else dismissSettledUpdateRunMachines();
  };
  const restart = async () => {
    if (!bridge || localUpdateVersion === null) return;
    saveUpdateEverythingResult({
      localVersion: localUpdateVersion,
      updatedServers: 0,
      updatedProviders: 0,
      failures: [],
      restarting: [],
    });
    if (!(await installLocalUpdate(bridge, localUpdateVersion))) clearSavedUpdateEverythingResult();
  };

  return (
    <Popover>
      <SidebarNoticeRow
        tone={view.tone}
        icon={
          view.tone === "error" ? (
            <TriangleAlertIcon />
          ) : run.phase === "countdown" ? (
            <CircleArrowUpIcon />
          ) : (
            <Spinner />
          )
        }
        label={view.label}
        detail={view.detail}
        main={<PopoverTrigger />}
        action={
          view.action !== null ? (
            <InlineButton onClick={runAction}>{actionLabel}</InlineButton>
          ) : null
        }
      />
      <PopoverPopup side="top" align="start" padding="none" width="sm">
        <div className="flex flex-col gap-1.5 p-3 text-xs">
          {run.localVersion !== null ? (
            <div className="flex items-center justify-between gap-3">
              <span>
                <T>This app</T>
              </span>
              <span className="text-muted-foreground tabular-nums">
                {localStatusLabel(run, local, now, m)}
              </span>
            </div>
          ) : bridge && localUpdateVersion !== null ? (
            <div className="flex items-center justify-between gap-3">
              <span>
                <T>This app</T>
              </span>
              <Button size="xs" variant="outline" onClick={() => void restart()}>
                <T>Restart to update</T>
              </Button>
            </div>
          ) : null}
          {machines.map(({ machine, status }) => (
            <div key={machine.environmentId} className="flex min-w-0 flex-col">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate">{machine.label}</span>
                <span
                  className={cn(
                    "shrink-0 tabular-nums",
                    status === "failed" ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {m(RUN_STATUS_LABELS[status])}
                  {status !== "done" && status !== "failed" && status !== "waiting"
                    ? ` ${formatUpdateElapsed(now - machine.startedAt, m)}`
                    : ""}
                </span>
              </div>
              {machine.failure !== null ? (
                <span className="break-words text-muted-foreground">{machine.failure}</span>
              ) : null}
            </div>
          ))}
          {view.action !== null ? (
            <div className="mt-1 flex justify-end gap-1">
              <Button size="xs" variant="outline" onClick={runAction}>
                {actionLabel}
              </Button>
              {settled && failed && view.action !== "dismiss" ? (
                <Button size="xs" variant="ghost" onClick={dismissSettledUpdateRunMachines}>
                  <T>Dismiss</T>
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
