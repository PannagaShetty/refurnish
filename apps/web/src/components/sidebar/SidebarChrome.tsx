import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuItemLabel,
  MenuSeparator,
  MenuShortcut,
} from "../ui/menu";
import {
  AlarmClockIcon,
  ArchiveIcon,
  LaptopIcon,
  SquareMenuIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartNoAxesColumnIcon,
  SettingsIcon,
} from "~/classicIcons";
import type { ReactNode } from "react";
import { T, useGT } from "gt-react";
import { lazy, memo, Suspense, useEffect } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { useStableCallback } from "../../hooks/useStableCallback";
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
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
  useSidebarMobile,
} from "../ui/sidebar";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { publishSidebarHistoryShelves, type SidebarHistoryShelf } from "./sidebarHistoryShelves";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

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

function HistoryNavigationItem({ direction }: { direction: HistoryDirection }) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt`Go back` : gt`Go forward`;
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <MenuItem disabled={!enabled} onClick={() => navigateHistory(direction)}>
      <Icon />
      <MenuItemLabel>{label}</MenuItemLabel>
      {shortcutLabel ? <MenuShortcut>{shortcutLabel}</MenuShortcut> : null}
    </MenuItem>
  );
}

function SidebarUtilityItem({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton aria-label={label} onClick={onClick} size="icon">
            {icon}
          </SidebarMenuButton>
        }
        label={label}
      />
    </SidebarMenuItem>
  );
}

const AccountAvatar = lazy(() =>
  import("../clerk/T3ConnectSidebarSignIn").then((module) => ({
    default: module.T3ConnectSidebarAvatar,
  })),
);

interface SidebarUtilityProps {
  machine: string | undefined;
  snoozedCount: number;
  settledCount: number;
  onRevealShelf: (shelf: SidebarHistoryShelf) => void;
}

const SidebarUtilityMenu = memo(function SidebarUtilityMenu({
  machine,
  snoozedCount,
  settledCount,
  onRevealShelf,
}: SidebarUtilityProps) {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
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
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  return (
    // Keep room for undo and updates at the minimum sidebar width.
    <SidebarMenu className="flex-row items-center @max-[14.5rem]:[&_[data-size=icon]]:max-w-6">
      {isOnUtilityPage ? (
        <SidebarMenuItem className="min-w-0 flex-1">
          <SidebarMenuButton onClick={handleBackClick}>
            <ArrowLeftIcon />
            <span>
              <T>Back</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ) : (
        <>
          {hasCloudPublicConfig() ? (
            <li className="flex shrink-0 items-center empty:hidden [-webkit-app-region:no-drag]">
              <Suspense fallback={null}>
                <AccountAvatar compact />
              </Suspense>
            </li>
          ) : null}
          <SidebarMenuItem className="shrink-0">
            <Menu>
              <MenuTrigger
                render={
                  <SidebarMenuButton
                    size="icon"
                    aria-label={gt`Navigation`}
                    title={gt`Navigation`}
                  />
                }
              >
                <SquareMenuIcon />
              </MenuTrigger>
              <MenuPopup align="start" side="top">
                <MenuItem
                  onClick={() => {
                    closeMobileSidebar();
                    void navigate({ to: "/" });
                  }}
                >
                  <LaptopIcon />
                  <MenuItemLabel>{gt`Home`}</MenuItemLabel>
                  {machine ? (
                    <span className="ms-auto truncate text-muted-foreground">{machine}</span>
                  ) : null}
                </MenuItem>
                {typeof window !== "undefined" && window.navigation ? (
                  <>
                    <HistoryNavigationItem direction="back" />
                    <HistoryNavigationItem direction="forward" />
                  </>
                ) : null}
                {snoozedCount || settledCount ? <MenuSeparator /> : null}
                {snoozedCount > 0 ? (
                  <MenuItem onClick={() => onRevealShelf("snoozed")}>
                    <AlarmClockIcon />
                    <MenuItemLabel>{gt({ context: "sidebar section" })`Snoozed`}</MenuItemLabel>
                    <span className="ms-auto text-muted-foreground tabular-nums">
                      {snoozedCount}
                    </span>
                  </MenuItem>
                ) : null}
                {settledCount > 0 ? (
                  <MenuItem onClick={() => onRevealShelf("settled")}>
                    <ArchiveIcon />
                    <MenuItemLabel>{gt({ context: "sidebar section" })`Settled`}</MenuItemLabel>
                    <span className="ms-auto text-muted-foreground tabular-nums">
                      {settledCount}
                    </span>
                  </MenuItem>
                ) : null}
                {pullRequestsSupported && !hiddenEntries.includes("pullRequests") && (
                  <MenuItem onClick={handlePullRequestsClick}>
                    <PullRequestGlyph.pullRequest />
                    <MenuItemLabel>{gt`Pull requests`}</MenuItemLabel>
                  </MenuItem>
                )}
                {issuesSupported && !hiddenEntries.includes("issues") && (
                  <MenuItem onClick={handleIssuesClick}>
                    <IssueGlyph.issue />
                    <MenuItemLabel>{gt`Issues`}</MenuItemLabel>
                  </MenuItem>
                )}
                {!hiddenEntries.includes("usage") && (
                  <MenuItem onClick={handleUsageClick}>
                    <ChartNoAxesColumnIcon />
                    <MenuItemLabel>{gt`Usage`}</MenuItemLabel>
                  </MenuItem>
                )}
              </MenuPopup>
            </Menu>
          </SidebarMenuItem>
          <li aria-hidden className="flex-1" />
          <SidebarUtilityItem
            icon={
              <>
                <SettingsIcon />
                {hasMcpFailures ? (
                  <span
                    aria-hidden
                    className="absolute right-1 top-1 size-2 rounded-full bg-warning ring-2 ring-sidebar"
                  />
                ) : null}
              </>
            }
            label={gt`Settings`}
            onClick={handleSettingsClick}
          />
        </>
      )}
      <SidebarThreadUndoNotice />
      <SidebarUpdatePill />
      <SidebarHostPressureWarning />
    </SidebarMenu>
  );
});

/**
 * Snoozed and Settled threads are out of the list until opened. The footer menu and the command
 * palette open them the same way: show a hidden sidebar, then open the shelf under its heading.
 */
function useRevealHistoryShelf({
  snoozedCount,
  settledCount,
  onRevealShelf,
}: Pick<SidebarUtilityProps, "snoozedCount" | "settledCount" | "onRevealShelf">) {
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
  return reveal;
}

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  isElectron,
  onRevealShelf,
  ...utilities
}: SidebarUtilityProps & { isElectron: boolean }) {
  const revealShelf = useRevealHistoryShelf({ ...utilities, onRevealShelf });
  return (
    <SidebarFooter className="@container">
      {/* Half the footer's gap: the icon buttons below already have space above their icons. */}
      <div className="-mb-1 flex flex-col gap-2 empty:hidden">
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
      </div>
      <div className={cn(isElectron && "drag-region")}>
        <SidebarUtilityMenu {...utilities} onRevealShelf={revealShelf} />
      </div>
    </SidebarFooter>
  );
});
