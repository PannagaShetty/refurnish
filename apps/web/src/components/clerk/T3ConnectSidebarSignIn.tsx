import { UserButton, useAuth, useClerk } from "@clerk/react";
import { T, useMessages } from "gt-react";
import type { ReactNode } from "react";
import { LogInIcon, RotateCwIcon } from "~/classicIcons";

import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { MenuItem, MenuItemLabel } from "../ui/menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { retryClerkLoad, useClerkLoadFailed } from "./clerkLoadFailure";
import { T3_CONNECT_ACCOUNT_PAGES, useT3ConnectAccountPage } from "./T3ConnectAccountPages";
import { useT3ConnectAuthPrompt } from "./useT3ConnectAuthPrompt";

export function T3ConnectSidebarSignIn() {
  if (!hasCloudPublicConfig()) return null;

  return <ConfiguredT3ConnectSidebarSignIn />;
}

export function T3ConnectSidebarAvatar({ compact = false }: { compact?: boolean }) {
  if (!hasCloudPublicConfig()) return null;

  return <ConfiguredT3ConnectSidebarAvatar compact={compact} />;
}

/**
 * Hands the main sidebar's "…" menu its account group: manage account and sign out when signed
 * in, sign in when signed out, retry when Clerk failed to load. Clerk stays out of the main bundle.
 */
export function T3ConnectSidebarAccountMenu({
  children,
}: {
  children: (accountItems: ReactNode) => ReactNode;
}) {
  if (!hasCloudPublicConfig()) return children(null);

  return <ConfiguredT3ConnectSidebarAccountMenu>{children}</ConfiguredT3ConnectSidebarAccountMenu>;
}

function ConfiguredT3ConnectSidebarAccountMenu({
  children,
}: {
  children: (accountItems: ReactNode) => ReactNode;
}) {
  const { isLoaded, isSignedIn } = useAuth();
  const clerk = useClerk();
  const loadFailed = useClerkLoadFailed();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  // Lives outside the menu popup: the profile's custom pages portal from here while it is open.
  const accountPage = useT3ConnectAccountPage();
  const openAccountPage = accountPage.open;

  let accountItems: ReactNode = null;
  if (loadFailed) {
    accountItems = (
      <MenuItem onClick={retryClerkLoad}>
        <MenuItemLabel>
          <T>Retry T3 Connect</T>
        </MenuItemLabel>
      </MenuItem>
    );
  } else if (isLoaded && !isSignedIn) {
    accountItems = (
      <MenuItem onClick={openAuthPrompt}>
        <MenuItemLabel>
          <T>Sign in to T3 Connect</T>
        </MenuItemLabel>
      </MenuItem>
    );
  } else if (isSignedIn) {
    accountItems = (
      <>
        {openAccountPage ? (
          <MenuItem onClick={() => openAccountPage(null)}>
            <MenuItemLabel>
              <T>Manage account</T>
            </MenuItemLabel>
          </MenuItem>
        ) : null}
        <MenuItem onClick={() => void clerk.signOut()}>
          <MenuItemLabel>
            <T>Sign out</T>
          </MenuItemLabel>
        </MenuItem>
      </>
    );
  }

  return (
    <>
      {children(accountItems)}
      {accountPage.portals}
    </>
  );
}

function ConfiguredT3ConnectSidebarAvatar({ compact }: { compact: boolean }) {
  const { isLoaded, isSignedIn } = useAuth();
  const m = useMessages();

  if (!isLoaded || !isSignedIn) return null;

  return (
    <UserButton
      appearance={{
        elements: {
          avatarBox: compact ? "size-6!" : "size-7",
          // Clerk's unlayered trigger reset (padding, radius, background) beats layered utilities.
          userButtonTrigger: compact
            ? "rounded-full! p-1! hover:bg-sidebar-row-hover!"
            : "mb-1! rounded-lg! p-1! hover:bg-sidebar-row-hover!",
        },
      }}
    >
      {T3_CONNECT_ACCOUNT_PAGES.map((page) => (
        <UserButton.UserProfilePage
          key={page.url}
          label={m(page.label)}
          labelIcon={page.icon}
          url={page.url}
        >
          {page.content}
        </UserButton.UserProfilePage>
      ))}
    </UserButton>
  );
}

function ConfiguredT3ConnectSidebarSignIn() {
  const { isLoaded, isSignedIn } = useAuth();
  const loadFailed = useClerkLoadFailed();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();

  if (loadFailed) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton onClick={retryClerkLoad}>
            <RotateCwIcon />
            <span>
              <T>Retry T3 Connect</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }
  if (!isLoaded || isSignedIn) return null;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton onClick={openAuthPrompt}>
          <LogInIcon />
          <span>
            <T>Sign in to T3 Connect</T>
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
