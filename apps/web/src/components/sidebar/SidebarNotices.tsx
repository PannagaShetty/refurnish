import { memo, type ReactNode, useEffect, useState } from "react";

import { usePrimaryEnvironmentId } from "../../state/environments";
import { cn } from "../../lib/utils";
import { useHostPressureNotice } from "./SidebarHostPressureWarning";
import {
  type SidebarNotice,
  SidebarNoticeMoreButton,
  SidebarNoticeMoreContext,
} from "./SidebarNoticeRow";
import { useProviderUpdateNotice } from "./SidebarProviderUpdatePill";
import { useArchitectureNotice, useManualUpdateNotice } from "./SidebarUpdatePill";
import { SidebarUpdateRunNotice } from "./SidebarUpdateRunNotice";
import { useUsageLimitNotice } from "./SidebarUsageLimitWarning";
import { useUpdateEverythingRun } from "./updateEverythingRun";

const EXIT_MS = 200;

/**
 * Updates, warnings and other temporary notices, in one place over the end of the thread list. The
 * list always keeps this row's height free after its last item (the group's margin in Sidebar.tsx), so
 * a notice that comes, changes or goes moves neither the list nor the footer icons below.
 * One notice shows, what the user started first; the rest stack above it on request.
 */
export const SidebarNotices = memo(function SidebarNotices() {
  const [expanded, setExpanded] = useState(false);
  const run = useUpdateEverythingRun();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  // This machine's provider updates are a step of the run, which already reports them.
  const runCoversProviders =
    run?.machines.some(
      (machine) => machine.updatesProviders && machine.environmentId === primaryEnvironmentId,
    ) ?? false;
  const runNotice: SidebarNotice | null = run && {
    key: "update-run",
    tone: "default",
    row: <SidebarUpdateRunNotice run={run} />,
  };
  const providerNotice = useProviderUpdateNotice(runCoversProviders);
  const pressureNotice = useHostPressureNotice();
  const usageNotice = useUsageLimitNotice();
  const manualNotice = useManualUpdateNotice();
  const architectureNotice = useArchitectureNotice();
  const notices = [
    runNotice,
    providerNotice,
    pressureNotice,
    usageNotice,
    run ? null : manualNotice,
    architectureNotice,
  ].filter((notice) => notice !== null);
  const [first, ...others] = notices;
  if (expanded && others.length === 0) setExpanded(false);

  return (
    <SidebarNoticeStack>
      {first ? (
        <>
          <SidebarNoticeMoreContext
            key={first.key}
            value={
              others.length > 0 ? (
                <SidebarNoticeMoreButton
                  count={others.length}
                  urgent={others.some((notice) => notice.tone !== "default")}
                  expanded={expanded}
                  onToggle={() => setExpanded((value) => !value)}
                />
              ) : null
            }
          >
            {first.row}
          </SidebarNoticeMoreContext>
          {expanded
            ? others.map((notice) => (
                <SidebarNoticeMoreContext key={notice.key} value={null}>
                  {notice.row}
                </SidebarNoticeMoreContext>
              ))
            : null}
        </>
      ) : null}
    </SidebarNoticeStack>
  );
});

/** Keeps the last notice on screen while it fades out. */
function SidebarNoticeStack({ children }: { readonly children: ReactNode }) {
  const [shown, setShown] = useState(children);
  if (children !== null && children !== shown) setShown(children);
  const exiting = children === null && shown !== null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer, because a skipped CSS transition must not keep a hidden notice mounted
  useEffect(() => {
    if (!exiting) return;
    const timer = window.setTimeout(() => setShown(null), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [exiting]);

  if (shown === null) return null;
  return (
    <div
      data-sidebar-notices=""
      inert={exiting}
      className={cn(
        // Opaque, with a short fade above it: list rows scroll underneath.
        "absolute inset-x-0 bottom-full z-20 flex flex-col-reverse gap-1 bg-sidebar px-(--sidebar-content-inset) transition-opacity duration-200 ease-out before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-2 before:bg-linear-to-t before:from-sidebar before:to-transparent group-data-[collapsible=icon]:hidden",
        exiting && "opacity-0",
      )}
    >
      {children ?? shown}
    </div>
  );
}
