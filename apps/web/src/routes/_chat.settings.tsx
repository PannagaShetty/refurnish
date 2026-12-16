import { workspaceAreaProps, requestWorkspaceContentFocus } from "../lib/workspaceFocus";
import {
  Outlet,
  createFileRoute,
  useLocation,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { T, useGT, useMessages, Var } from "gt-react";
import { resolveEventKeys } from "@t3tools/shared/keybindings";
import { ArrowLeftIcon, RotateCcwIcon, XIcon } from "~/classicIcons";
import { Button } from "../components/ui/button";
import { closeOpenPopups } from "../components/ui/open-popups";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useSettingsRestore } from "../components/settings/SettingsPanels";

import { getCommandPaletteOpener } from "../commandPaletteStore";
import { isElectron } from "../env";
import { registerCommands } from "../shortcuts/dispatcher";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { useCloseAppModal } from "../components/sidebar/mainAppLocation";
import { SettingsList } from "../components/settings/SettingsColumn";
import { SETTINGS_LABEL, settingsPageLabel } from "../components/settings/settingsPageLabels";
import {
  SettingsScopeProvider,
  useSettingsScope,
} from "../components/settings/SettingsScopeContext";
import { useEnvironments } from "../state/environments";
import { SettingsScopeNotice } from "../components/settings/SettingsScopeNotice";
import { SETTINGS_DEVICE_ONLY_PATHS } from "../components/settings/SettingsScopeSentence";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import { useRenderedSettingsPathname } from "../components/settings/useRenderedSettingsPathname";
import {
  redirectSettingsEntry,
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "../components/settings/settingsScopeNavigation";
import {
  getSettingsSearchTargetScope,
  getThreadAutoSettlementSearchAvailability,
  isSettingsSearchScopeAvailable,
  type SettingsPath,
} from "../components/settings/settingsSearch";

function RestoreDeviceDefaultsButton({ onRestored }: { onRestored: () => void }) {
  const { changedSettingLabels, restoreDefaults } = useSettingsRestore(onRestored);
  return (
    <Button
      size="xs"
      variant="ghost"
      disabled={changedSettingLabels.length === 0}
      onClick={() => void restoreDefaults()}
    >
      <RotateCcwIcon className="size-3.5" />
      <span className="max-sm:sr-only">
        <T>Restore device defaults</T>
      </span>
    </Button>
  );
}

function SettingsScopeBoundary({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { scope, connectedEnvironments } = useSettingsScope();
  const { environments } = useEnvironments();
  const gt = useGT();
  const m = useMessages();
  // A pending navigation's hash targets the page still loading, not the one on screen.
  const hash = useLocation({
    select: (location) => (location.pathname === pathname ? location.hash : ""),
  });
  const searchTarget = getSettingsSearchTargetScope(hash);
  const agentFeedbackAvailability = searchTarget?.agentFeedbackOnly
    ? {
        eligibleEnvironmentIds: environments
          .filter(
            (environment) =>
              environment.connection.phase === "connected" &&
              environment.serverConfig?.environment.capabilities.agentFeedback === true,
          )
          .map((environment) => environment.environmentId),
        isTargetAvailable:
          connectedEnvironments.length > 0 &&
          connectedEnvironments.every(
            (environment) =>
              environment.serverConfig?.environment.capabilities.agentFeedback === true,
          ),
      }
    : null;
  const targetAvailability =
    agentFeedbackAvailability ??
    (searchTarget?.requiresThreadAutoSettlement
      ? getThreadAutoSettlementSearchAvailability(environments, scope)
      : null);
  if (
    scope.kind !== "unavailable" &&
    searchTarget &&
    targetAvailability &&
    !targetAvailability.isTargetAvailable
  ) {
    return (
      <SettingsScopeNotice
        target="environment"
        targetId={hash}
        eligibleEnvironmentIds={targetAvailability.eligibleEnvironmentIds}
      >
        {targetAvailability.eligibleEnvironmentIds.length > 0
          ? gt`${{ title: m(searchTarget.title) }} requires a supporting environment. Choose one to continue.`
          : gt`${{ title: m(searchTarget.title) }} requires a supporting environment. Connect or update an environment to continue.`}
      </SettingsScopeNotice>
    );
  }
  if (
    scope.kind !== "unavailable" &&
    searchTarget &&
    !isSettingsSearchScopeAvailable(searchTarget.scope, scope.kind)
  ) {
    const target =
      searchTarget.scope === "environment" ||
      searchTarget.scope === "project" ||
      searchTarget.scope === "checkout"
        ? searchTarget.scope
        : "all";
    return (
      <SettingsScopeNotice target={target} targetId={hash}>
        {gt`${{ title: m(searchTarget.title) }} is not available for the selected target. Choose its owning scope to continue.`}
      </SettingsScopeNotice>
    );
  }
  // Scheduled tasks shows disconnected machines itself and must keep an open editor's draft.
  if (
    SETTINGS_DEVICE_ONLY_PATHS.has(pathname) ||
    pathname === "/settings/projects" ||
    pathname === "/settings/scheduled-tasks"
  ) {
    return children;
  }
  if (scope.kind === "unavailable")
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">{scope.message}</p>
      </SettingsPageContainer>
    );
  if (scope.kind === "environment" && connectedEnvironments.length === 0) {
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">
          <T>
            Reconnect <Var>{scope.label}</Var> to change its settings.
          </T>
        </p>
      </SettingsPageContainer>
    );
  }
  return children;
}

// Detail pages linked from another page go back to it.
const SETTINGS_DETAIL_PAGE_PARENTS: Readonly<Record<string, SettingsPath>> = {
  "/settings/diagnostics": "/settings/maintenance",
  "/settings/open-source-licenses": "/settings/about",
};

/**
 * Settings is one narrow column in the main pane, over the thread it opened from; the app
 * sidebar stays. `/settings` is the list (a search field over the everyday settings); every
 * other settings route is its page in the same column, behind a back arrow.
 */
function SettingsContentLayout() {
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const navigate = useNavigate();
  const closeSettings = useCloseAppModal();
  const contentArea = workspaceAreaProps("settings", 1, gt`Settings content`);
  const pathname = useRenderedSettingsPathname();
  const normalizedPathname = pathname.replace(/\/+$/, "");
  const isList = normalizedPathname === "/settings";
  const { search, environment } = useSettingsScope();
  const contentScopeKey =
    pathname === "/settings/diagnostics" ||
    pathname === "/settings/providers" ||
    pathname === "/settings/tools"
      ? environment?.environmentId
      : JSON.stringify(search);
  const [restoreSignal, setRestoreSignal] = useState(0);
  // Kept here so a page opened from the results comes back to them.
  const [query, setQuery] = useState("");
  const paneRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const focusSearchOnListRef = useRef(false);
  // History entries past this one were opened inside settings; Back and Esc step through them.
  const [openIndex] = useState(() => router.state.location.state.__TSR_index);
  const [opener] = useState(
    () =>
      getCommandPaletteOpener() ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null),
  );
  const pageLabel = settingsPageLabel(normalizedPathname);

  const leaveSettings = () => {
    // Closing unmounts a focused field without a blur; blur first so commit-on-blur rows commit.
    blurFocusedWithin(paneRef.current);
    void closeSettings();
    requestAnimationFrame(() => {
      if (opener?.isConnected && opener !== document.body && !opener.closest("[inert]")) {
        opener.focus({ preventScroll: true });
      } else {
        requestWorkspaceContentFocus();
      }
    });
  };
  const goBack = () => {
    if (router.state.location.state.__TSR_index > openIndex) {
      router.history.back();
      return;
    }
    void navigate({
      to: SETTINGS_DETAIL_PAGE_PARENTS[normalizedPathname] ?? "/settings",
      hash: "",
      replace: true,
    });
  };
  const focusSearch = () => {
    if (isList) {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }
    focusSearchOnListRef.current = true;
    void navigate({ to: "/settings", hash: "", state: { settingsFromList: true } });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the pane on open, as the modal it replaces did; popups opened before it would stay drawn over it
  useEffect(() => {
    closeOpenPopups();
    paneRef.current?.focus({ preventScroll: true });
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the search field once the list renders after a search shortcut on a page
  useEffect(() => {
    if (!isList || !focusSearchOnListRef.current) return;
    focusSearchOnListRef.current = false;
    searchInputRef.current?.focus();
  }, [isList]);

  // Leaving a page unmounts a focused field during a commit, when React no longer delivers its
  // blur, so commit-on-blur rows would drop what was typed. Blur text fields before the
  // navigation renders; other controls keep their focus. Not onBeforeNavigate: the router skips
  // it while a past redirect is still recorded.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- router listener that blurs a field before navigation unmounts it
  useEffect(
    () =>
      router.subscribe("onBeforeLoad", ({ pathChanged }) => {
        const focused = document.activeElement;
        if (pathChanged && focused?.matches("input, textarea, [contenteditable]")) {
          blurFocusedWithin(paneRef.current);
        }
      }),
    [router],
  );

  // Esc steps back to where she was: out of a search, back to the list from a page opened
  // there, else out of settings. It observes after every other scope, so menus, dialogs and
  // fields that use Esc keep it.
  const onEscape = useEffectEvent(() => {
    if (isList && query) {
      setQuery("");
      return;
    }
    if (!isList && router.state.location.state.__TSR_index > openIndex) {
      router.history.back();
      return;
    }
    leaveSettings();
  });
  const onSearchShortcut = useEffectEvent(focusSearch);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the pane's Esc and search shortcuts with the app's key dispatcher
  useEffect(() => {
    const ownsKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target === document.body) return true;
      return (
        target instanceof Element &&
        paneRef.current?.contains(target) === true &&
        target.closest(PANE_KEY_OWNER_SELECTOR) === null
      );
    };
    return registerCommands(
      {},
      {
        observe: (event, consumed) => {
          if (consumed || event.repeat || event.isComposing || event.keyCode === 229) return;
          if (event.key === "Escape") {
            if (!ownsKey(event)) return;
            event.preventDefault();
            onEscape();
            return;
          }
          const eventKeys = resolveEventKeys(event);
          const isFindShortcut =
            eventKeys.has("f") &&
            (event.metaKey || event.ctrlKey) &&
            !event.altKey &&
            !event.shiftKey;
          // Shift is allowed only when the layout types "/" with it (German Shift+7); Shift on
          // the physical Slash key types "?" or "," instead.
          const isSlashShortcut =
            eventKeys.has("/") &&
            (event.key === "/" || !event.shiftKey) &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.altKey;
          if (!isFindShortcut && !isSlashShortcut) return;
          if (!ownsKey(event)) return;
          const target = event.target;
          if (
            isSlashShortcut &&
            target instanceof HTMLElement &&
            (target.tagName === "INPUT" ||
              target.tagName === "TEXTAREA" ||
              target.isContentEditable)
          ) {
            return;
          }
          event.preventDefault();
          onSearchShortcut();
        },
      },
    );
  }, []);

  return (
    <div
      ref={paneRef}
      {...contentArea}
      tabIndex={-1}
      role="region"
      aria-label={gt`Settings`}
      // Keyboard guards that skip dialogs exempt this, because settings owns its shortcuts.
      data-app-modal=""
      data-settings-pane=""
      className="absolute inset-0 z-40 flex min-h-0 flex-col bg-background text-foreground outline-none"
    >
      <WorkspacePageHeader electron={isElectron}>
        <h1 data-settings-pane-title="" className="min-w-0 flex-1 truncate">
          {m(SETTINGS_LABEL)}
        </h1>
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt`Close settings`}
              data-settings-pane-close=""
              onClick={leaveSettings}
            />
          }
          label={gt`Close (Esc)`}
          side="bottom"
        >
          <XIcon />
        </SharedTooltipTrigger>
      </WorkspacePageHeader>
      {isList ? (
        <SettingsList query={query} onQueryChange={setQuery} searchInputRef={searchInputRef} />
      ) : (
        <>
          <div className="mx-auto w-full max-w-2xl shrink-0 px-4 sm:px-5">
            <div data-settings-page-header="">
              <SharedTooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={gt`Back`}
                    data-settings-page-back=""
                    onClick={goBack}
                  />
                }
                label={gt`Back`}
                side="bottom"
              >
                <ArrowLeftIcon />
              </SharedTooltipTrigger>
              <h2>{pageLabel ? m(pageLabel) : null}</h2>
              {normalizedPathname === "/settings/general" ? (
                <RestoreDeviceDefaultsButton
                  onRestored={() => setRestoreSignal((value) => value + 1)}
                />
              ) : null}
            </div>
          </div>
          <div key={`${contentScopeKey}:${restoreSignal}`} className="min-h-0 flex flex-1 flex-col">
            <SettingsScopeBoundary pathname={pathname}>
              <Outlet />
            </SettingsScopeBoundary>
          </div>
        </>
      )}
    </div>
  );
}

// Layers inside the pane that own their keys.
const PANE_KEY_OWNER_SELECTOR =
  '[role="dialog"]:not([data-app-modal]), [role="alertdialog"], [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal]), [role="menu"], [role="listbox"], [data-popup-open], [data-context-menu="true"], [data-keybinding-capture]';

function blurFocusedWithin(container: HTMLElement | null) {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && container?.contains(focused)) focused.blur();
}

function SettingsRouteLayout() {
  const rawSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const pathname = useRenderedSettingsPathname();
  return (
    <SettingsScopeProvider
      search={rawSearch}
      singleEnvironment={
        pathname === "/settings/providers" ||
        pathname === "/settings/secrets" ||
        pathname === "/settings/tools"
      }
      deviceOnly={SETTINGS_DEVICE_ONLY_PATHS.has(pathname)}
      onChange={(next) => {
        // Send every axis so retain middleware recognizes "all" as an explicit target.
        void navigate({
          // Read at call time: subscribing would hand every scope consumer a new context value on
          // each click. A pending navigation's target wins over the page still on screen.
          to: router.state.location.pathname,
          search: () => ({
            project: next.project,
            machine: next.machine,
            checkout: next.checkout,
          }),
          hash: "",
          resetScroll: false,
        });
      }}
    >
      <SettingsContentLayout />
    </SettingsScopeProvider>
  );
}

export const Route = createFileRoute("/_chat/settings")({
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  beforeLoad: redirectSettingsEntry,
  component: SettingsRouteLayout,
});
