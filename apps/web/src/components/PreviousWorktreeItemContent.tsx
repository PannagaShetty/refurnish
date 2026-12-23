import { T } from "gt-react";
import { HistoryIcon } from "~/classicIcons";

import { MiddleTruncate } from "./ui/middle-truncate";

export function PreviousWorktreeItemContent({ branch }: { branch: string | null }) {
  return (
    <span className="flex min-w-0 items-start gap-2">
      <HistoryIcon className="mt-px size-4 text-muted-foreground" />
      <span className="flex min-w-0 flex-col">
        <span>
          <T>Previous worktree</T>
        </span>
        {branch ? (
          <span className="min-w-0 text-xs text-muted-foreground">
            <MiddleTruncate value={branch} />
          </span>
        ) : null}
      </span>
    </span>
  );
}
