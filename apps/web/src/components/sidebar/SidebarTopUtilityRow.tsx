import { cn } from "~/lib/utils";

import { SidebarUtilityMenu } from "./SidebarChrome";

/** Settings, pull requests, issues, usage and updates, moved from the sidebar footer to under its header. */
export function SidebarTopUtilityRow({ isElectron }: { isElectron: boolean }) {
  return (
    <div
      className={cn("basis-full pb-1", isElectron && "drag-region")}
      style={{ paddingInlineStart: "var(--sidebar-content-inset)" }}
      data-sidebar-top-utility=""
    >
      <SidebarUtilityMenu />
    </div>
  );
}
