import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuItemLabel,
  MenuSeparator,
  MenuShortcut,
} from "../ui/menu";
import { ArrowLeftIcon, EllipsisIcon } from "~/classicIcons";
import type { ReactNode } from "react";
import { T, useGT } from "gt-react";
import { lazy, memo, Suspense } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { hasMcpFailuresAtom } from "../../state/presentation";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { cn } from "../../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";

import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebarMobile,
} from "../ui/sidebar";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { observeResize } from "~/lib/observeResize";
import { SidebarHeaderIconButton } from "./SidebarThreadHeader";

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
        {/* Search, projects, new thread, then the "…" menu. */}
        <div className="w-22" />
        <div className="w-7" />
        {isElectron ? <div className="w-2" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationItem({ direction }: { direction: HistoryDirection }) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt`Go back` : gt`Go forward`;
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  return (
    <MenuItem disabled={!enabled} onClick={() => navigateHistory(direction)}>
      <MenuItemLabel>{label}</MenuItemLabel>
      {shortcutLabel ? <MenuShortcut>{shortcutLabel}</MenuShortcut> : null}
    </MenuItem>
  );
}

// Clerk loads on demand; until then (and without cloud config) the menu has no account group.
const T3ConnectSidebarAccountMenu = lazy(() =>
  import("../clerk/T3ConnectSidebarSignIn").then((module) => ({
    default: module.T3ConnectSidebarAccountMenu,
  })),
);

export interface SidebarMoreMenuProps {
  machine: string | undefined;
  snoozedCount: number;
  settledCount: number;
  onRevealShelf: (shelf: "snoozed" | "settled") => void;
}

/** The sidebar header's "…": navigation, the utility pages, Settings and the account. */
export const SidebarMoreMenu = memo(function SidebarMoreMenu({
  machine,
  snoozedCount,
  settledCount,
  onRevealShelf,
}: SidebarMoreMenuProps) {
  const navigate = useNavigate();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };
  const handleUsageClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/usage" });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const showPullRequests = pullRequestsSupported && !hiddenEntries.includes("pullRequests");
  const showIssues = issuesSupported && !hiddenEntries.includes("issues");
  const showUsage = !hiddenEntries.includes("usage");
  const usageShortcutLabel = shortcutLabelForCommand(keybindings, "usage.open");
  const hasPlacesGroup =
    snoozedCount > 0 || settledCount > 0 || showPullRequests || showIssues || showUsage;
  const label = gt`More`;

  const renderMenu = (accountItems: ReactNode) => (
    <Menu>
      <MenuTrigger render={<SidebarHeaderIconButton label={label} />}>
        <EllipsisIcon />
        {hasMcpFailures ? (
          <span
            aria-hidden
            data-sidebar-more-warning=""
            className="absolute top-0.5 right-0.5 size-2 rounded-full bg-warning ring-2 ring-sidebar"
          />
        ) : null}
      </MenuTrigger>
      <MenuPopup align="end" side="bottom" data-sidebar-app-menu="">
        <MenuItem
          onClick={() => {
            closeMobileSidebar();
            void navigate({ to: "/" });
          }}
        >
          <MenuItemLabel>{gt`Home`}</MenuItemLabel>
          {machine ? (
            <span className="ms-auto truncate ps-3 text-muted-foreground">{machine}</span>
          ) : null}
        </MenuItem>
        {typeof window !== "undefined" && window.navigation ? (
          <>
            <HistoryNavigationItem direction="back" />
            <HistoryNavigationItem direction="forward" />
          </>
        ) : null}
        {hasPlacesGroup ? <MenuSeparator /> : null}
        {snoozedCount > 0 ? (
          <MenuItem onClick={() => onRevealShelf("snoozed")}>
            <MenuItemLabel>{gt({ context: "sidebar section" })`Snoozed`}</MenuItemLabel>
            <span className="ms-auto ps-3 text-muted-foreground tabular-nums">{snoozedCount}</span>
          </MenuItem>
        ) : null}
        {settledCount > 0 ? (
          <MenuItem onClick={() => onRevealShelf("settled")}>
            <MenuItemLabel>{gt({ context: "sidebar section" })`Settled`}</MenuItemLabel>
            <span className="ms-auto ps-3 text-muted-foreground tabular-nums">{settledCount}</span>
          </MenuItem>
        ) : null}
        {showPullRequests ? (
          <MenuItem onClick={handlePullRequestsClick}>
            <MenuItemLabel>{gt`Pull requests`}</MenuItemLabel>
          </MenuItem>
        ) : null}
        {showIssues ? (
          <MenuItem onClick={handleIssuesClick}>
            <MenuItemLabel>{gt`Issues`}</MenuItemLabel>
          </MenuItem>
        ) : null}
        {showUsage ? (
          <MenuItem onClick={handleUsageClick}>
            <MenuItemLabel>{gt`Usage`}</MenuItemLabel>
            {usageShortcutLabel ? <MenuShortcut>{usageShortcutLabel}</MenuShortcut> : null}
          </MenuItem>
        ) : null}
        <MenuSeparator />
        <MenuItem onClick={handleSettingsClick}>
          <MenuItemLabel>{gt`Settings`}</MenuItemLabel>
        </MenuItem>
        {accountItems ? (
          <>
            <MenuSeparator />
            {accountItems}
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );

  if (!hasCloudPublicConfig()) return renderMenu(null);
  // Only the account group waits for Clerk; the fallback is the same button, so nothing shifts.
  return (
    <Suspense fallback={renderMenu(null)}>
      <T3ConnectSidebarAccountMenu>{renderMenu}</T3ConnectSidebarAccountMenu>
    </Suspense>
  );
});

/** Leads back to the main app from the project, pull request, issue and workflow pages. */
export function SidebarUtilityBackRow() {
  const navigateToMainApp = useNavigateToMainApp();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  if (!isOnUtilityPage) return null;
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          onClick={() => {
            if (isMobile) setOpenMobile(false);
            void navigateToMainApp();
          }}
        >
          <ArrowLeftIcon />
          <span>
            <T>Back</T>
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/**
 * Undo, update and host notices float over the bottom of the thread list in the composer pill's
 * surface. While any shows, the sidebar's `--sidebar-notices-height` grows by its height so the
 * list can scroll its last row clear of them.
 */
export const SidebarFloatingNotices = memo(function SidebarFloatingNotices() {
  const reserveListSpace = (layer: HTMLDivElement) => {
    const host = layer.parentElement;
    if (!host) return;
    const stop = observeResize(layer, ([entry]) => {
      const height = entry?.borderBoxSize[0]?.blockSize ?? layer.offsetHeight;
      // The layer sits 12px above the sidebar's bottom edge.
      host.style.setProperty("--sidebar-notices-height", `${height > 0 ? height + 12 : 0}px`);
    });
    return () => {
      stop();
      host.style.removeProperty("--sidebar-notices-height");
    };
  };

  return (
    <div data-sidebar-notices="" ref={reserveListSpace}>
      <SidebarProviderUpdatePill />
      <SidebarUpdateArchitectureWarning />
      <SidebarMenu data-sidebar-notice-pill="">
        <SidebarThreadUndoNotice />
        <SidebarUpdatePill />
        <SidebarHostPressureWarning />
      </SidebarMenu>
    </div>
  );
});
