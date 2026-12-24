import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import {
  arrangeSidebarGroups,
  type SidebarGroupEntry,
  type SidebarListItem,
} from "../Sidebar.logic";

/** A thread group as one project folder lists it: only the members in that project. */
export interface ProjectFolderGroup extends SidebarGroupEntry<EnvironmentThreadShell> {
  /** The folder's project key. A group can list in several folders, so its heading needs both. */
  readonly folder: string;
}

const NO_PINNED_GROUPS: readonly string[] = [];
const asksForNothing = () => undefined;

/**
 * Splits an open folder's threads into its groups, by name, and the rest. Groups always list; only
 * the rest count toward the folder's preview limit. A closed folder draws no headings, so there
 * every thread counts as single.
 */
export function splitProjectFolder(
  folder: string,
  threads: readonly EnvironmentThreadShell[],
  collapsed: boolean,
): {
  readonly groups: readonly ProjectFolderGroup[];
  readonly grouped: readonly EnvironmentThreadShell[];
  readonly single: readonly EnvironmentThreadShell[];
} {
  if (collapsed) return { groups: [], grouped: [], single: threads };
  const groups = arrangeSidebarGroups({
    threads: threads.filter((thread) => thread.group),
    pinnedGroupIds: NO_PINNED_GROUPS,
    askedAt: asksForNothing,
  }).unpinned.map((entry) => ({ ...entry, folder }));
  return {
    groups,
    grouped: groups.flatMap(({ members }) => members),
    single: threads.filter((thread) => !thread.group),
  };
}

/** The sidebar's items with the headings that folders draw ahead of the folders themselves. */
export function activeGroupsFirst(items: readonly SidebarListItem[]): readonly SidebarListItem[] {
  const drawnByFolder = (item: SidebarListItem) =>
    item.kind === "group" && item.section === "active";
  return [...items.filter(drawnByFolder), ...items.filter((item) => !drawnByFolder(item))];
}
