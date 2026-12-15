import {
  isDefaultSidebarRowLayout as isDefaultSharedSidebarRowLayout,
  resolveSidebarRowLayout as resolveSharedSidebarRowLayout,
  storedSidebarRowLayout as storedSharedSidebarRowLayout,
  type SidebarRowLayout,
  type SidebarRowToken,
  type StoredSidebarRowLayout,
} from "@t3tools/client-runtime/thread-row-layout";

export * from "@t3tools/client-runtime/thread-row-layout";

/**
 * The desktop sidebar's default card: icon, title and time on one line, and a second line only
 * when the thread has live details, such as running terminals, a pull request or another machine.
 * The provider shows in the hover card, not on every row. Saved layouts keep their own lines.
 */
export const DESKTOP_DEFAULT_STORED_LAYOUT: NonNullable<
  Parameters<typeof resolveSharedSidebarRowLayout>[1]
> = {
  top: ["projectIcon", "title", "time"],
  middle: [],
  bottom: ["environment:wide", "spacer", "terminals", "subagents", "pullRequest", "issues"],
  hidden: ["projectName", "branch:wide", "agents"],
};

// These shadow the shared exports above, so the sidebar, its drafts and the layout editor all
// read the desktop default.
export function resolveSidebarRowLayout(stored: StoredSidebarRowLayout): SidebarRowLayout {
  return resolveSharedSidebarRowLayout(stored, DESKTOP_DEFAULT_STORED_LAYOUT);
}

export function isDefaultSidebarRowLayout(layout: SidebarRowLayout) {
  return isDefaultSharedSidebarRowLayout(layout, DESKTOP_DEFAULT_STORED_LAYOUT);
}

export function storedSidebarRowLayout(layout: SidebarRowLayout): StoredSidebarRowLayout {
  return storedSharedSidebarRowLayout(layout, DESKTOP_DEFAULT_STORED_LAYOUT);
}

export const DEFAULT_SIDEBAR_ROW_LAYOUT = resolveSidebarRowLayout({});

const SHARED_TEXT_CLASS_NAME = "min-w-0 max-w-max basis-0 grow-[100]";

/**
 * Text items split a crowded line evenly and give back what they don't need, so a short branch
 * keeps its full width beside a long project name. Spacers get only what the text leaves over.
 */
export function sidebarRowItemFlexClassName(token: SidebarRowToken, titleStretches: boolean) {
  switch (token.id) {
    case "spacer":
      return "min-w-0 flex-1";
    case "title":
      // A crowded line still leaves the title a few characters.
      return titleStretches
        ? "min-w-12 basis-0 grow-[100]"
        : "min-w-12 max-w-max basis-0 grow-[100]";
    case "projectName":
      return SHARED_TEXT_CLASS_NAME;
    case "branch":
    case "environment":
      return token.form === "compact" ? "shrink-0" : SHARED_TEXT_CLASS_NAME;
    default:
      return "shrink-0";
  }
}
