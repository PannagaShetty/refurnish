import { T, useGT } from "gt-react";
import { memo, useEffect } from "react";
import { Link, useLocation } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { useStableCallback } from "../../hooks/useStableCallback";
import { hasMcpFailuresAtom } from "../../state/presentation";
import { cn } from "../../lib/utils";

import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { SidebarFooter, SidebarTrigger, useSidebar, useSidebarMobile } from "../ui/sidebar";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { publishSidebarHistoryShelves, type SidebarHistoryShelf } from "./sidebarHistoryShelves";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { observeResize } from "~/lib/observeResize";
import { readPullRequestListPreferences } from "~/components/pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "~/components/issue/issueListPreferences";
import "./SidebarFooterLine.css";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
}: {
  isElectron: boolean;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const backdropVariant = resolveSidebarStageBackdropVariant(
    stageLabel,
    environmentIdentificationMode,
  );
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
    <div
      className={cn(
        "relative flex h-[var(--workspace-topbar-height)] min-w-0 flex-1 flex-row items-center",
        isElectron && "drag-region",
      )}
    >
      {backdropVariant ? <SidebarStageBackdrop variant={backdropVariant} /> : null}
      <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
        <SidebarTrigger
          variant={backdropVariant ? "media-navigation" : "ghost"}
          className="relative top-auto translate-y-0"
          aria-label={gt`Toggle main sidebar`}
        />
      </div>
      <div className="relative z-10 flex h-8 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 overflow-hidden py-0.5">
        <div className="hidden md:ml-[var(--workspace-titlebar-content-left)] md:block" />
        {pillLabel ? (
          <div className="ml-1 flex h-7 items-center">
            <Badge data-environment-identification="pill" size="sm" variant="secondary">
              {pillLabel}
            </Badge>
          </div>
        ) : null}
      </div>
    </div>
  );
});

export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <div className="w-22" />
        {isElectron ? <div className="w-2" /> : null}
      </div>
    </div>
  );
}

interface SidebarHistoryShelfProps {
  snoozedCount: number;
  settledCount: number;
  onRevealShelf: (shelf: SidebarHistoryShelf) => void;
}

/**
 * Hands the command palette the Snoozed and Settled shelves, which live as sections at the end
 * of the thread list. Opening one from the palette first opens a hidden sidebar.
 */
function SidebarHistoryShelfPublisher({
  snoozedCount,
  settledCount,
  onRevealShelf,
}: SidebarHistoryShelfProps) {
  const { isMobile, open, openMobile, setOpen, setOpenMobile } = useSidebar();
  const reveal = useStableCallback((shelf: SidebarHistoryShelf) => {
    if (isMobile && !openMobile) setOpenMobile(true);
    if (!isMobile && !open) setOpen(true);
    onRevealShelf(shelf);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes shelf counts to the command palette's external store
  useEffect(
    () => publishSidebarHistoryShelves({ snoozed: snoozedCount, settled: settledCount, reveal }),
    [snoozedCount, settledCount, reveal],
  );
  return null;
}

/**
 * Pull requests, Issues, Usage and Settings as quiet words in the section label style. There is
 * no Home word: any thread row or New thread goes there. On a project, pull request, issue or
 * workflow page a Back word leads the line and returns to the last main app view.
 */
const SidebarFooterWords = memo(function SidebarFooterWords() {
  const gt = useGT();
  const navigateToMainApp = useNavigateToMainApp();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const pathname = useLocation({ select: (location) => location.pathname });
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const [hiddenEntries] = useHiddenNavigationEntries();
  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };
  const onSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  const onUsage = pathname === "/usage" || pathname === "/usage/";

  return (
    <nav data-sidebar-footer-words="" aria-label={gt`Navigation`}>
      {isSidebarUtilityPage(pathname) ? (
        <button
          type="button"
          data-sidebar-footer-word=""
          onClick={() => {
            closeMobileSidebar();
            void navigateToMainApp();
          }}
        >
          <span aria-hidden>{"← "}</span>
          <T>Back</T>
        </button>
      ) : null}
      {!hiddenEntries.includes("pullRequests") && (
        <Link
          to="/pull-requests"
          search={readPullRequestListPreferences()}
          data-sidebar-footer-word=""
          aria-current={pathname === "/pull-requests" ? "page" : undefined}
          aria-label={gt`Pull requests`}
          onClick={closeMobileSidebar}
        >
          <span data-sidebar-footer-long="">{gt`Pull requests`}</span>
          <span data-sidebar-footer-short="" aria-hidden>
            {gt({ context: "short sidebar link to the pull requests list" })`PRs`}
          </span>
        </Link>
      )}
      {!hiddenEntries.includes("issues") && (
        <Link
          to="/issues"
          search={readIssueListPreferences()}
          data-sidebar-footer-word=""
          aria-current={pathname === "/issues" ? "page" : undefined}
          onClick={closeMobileSidebar}
        >
          {gt`Issues`}
        </Link>
      )}
      {!hiddenEntries.includes("usage") && (
        <Link
          to="/usage"
          data-sidebar-footer-word=""
          aria-current={onUsage ? "page" : undefined}
          onClick={closeMobileSidebar}
        >
          {gt`Usage`}
        </Link>
      )}
      <Link
        to="/settings"
        data-sidebar-footer-word=""
        aria-current={onSettings ? "page" : undefined}
        onClick={closeMobileSidebar}
      >
        {gt`Settings`}
        {hasMcpFailures ? <span aria-hidden data-sidebar-footer-dot="" /> : null}
      </Link>
    </nav>
  );
});

/**
 * The sidebar's last line: the three words, or for a while a notice in their place (undo, a
 * provider update, a running update). Update and host warning buttons sit at its end. The line
 * keeps one height, so the thread list above never moves (SidebarFooterLine.css).
 */
export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  isElectron,
  ...shelves
}: SidebarHistoryShelfProps & { isElectron: boolean }) {
  return (
    <SidebarFooter className="@container">
      <SidebarHistoryShelfPublisher {...shelves} />
      <div className="flex flex-col gap-2 empty:hidden">
        <SidebarUpdateArchitectureWarning />
      </div>
      <div data-sidebar-footer-line="" className={cn(isElectron && "drag-region")}>
        <SidebarFooterWords />
        <div data-sidebar-footer-notices="">
          <SidebarThreadUndoNotice />
          <SidebarProviderUpdatePill />
        </div>
        <ul data-sidebar-footer-controls="">
          <SidebarUpdatePill />
          <SidebarHostPressureWarning />
        </ul>
      </div>
    </SidebarFooter>
  );
});
