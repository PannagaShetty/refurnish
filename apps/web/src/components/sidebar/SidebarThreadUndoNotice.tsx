import { useAtomValue } from "@effect/atom-react";
import { msg, useMessages, plural, part } from "gt-react";
import { Undo2Icon } from "~/classicIcons";
import { useState } from "react";

import {
  threadUndoLabel,
  undoLatestThreadAction,
  useThreadUndoNotice,
} from "../../hooks/showThreadUndoNotice";
import { cn } from "../../lib/utils";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { SidebarMenuItem } from "../ui/sidebar";

const SHORT_SUMMARY = {
  Settled: ({ count }: { count: number }) =>
    msg`${plural(
      { count },
      {
        "=1": "Settled,",
        other: part`Settled ${{ count }},`,
      },
    )}`,
  Snoozed: ({ count }: { count: number }) =>
    msg`${plural(
      { count },
      {
        "=1": "Snoozed,",
        other: part`Snoozed ${{ count }},`,
      },
    )}`,
  Unpinned: ({ count }: { count: number }) =>
    msg`${plural(
      { count },
      {
        "=1": "Unpinned,",
        other: part`Unpinned ${{ count }},`,
      },
    )}`,
  Archived: ({ count }: { count: number }) =>
    msg`${plural(
      { count },
      {
        "=1": "Archived,",
        other: part`Archived ${{ count }},`,
      },
    )}`,
  Discarded: ({ count }: { count: number }) =>
    msg`${plural(
      { count },
      {
        "=1": "Discarded,",
        other: part`Discarded ${{ count }},`,
      },
    )}`,
};

/** The undo line in the sidebar's floating notice pill, over the bottom of the thread list. */
export function SidebarThreadUndoNotice() {
  const notice = useThreadUndoNotice((state) => state.notice);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const m = useMessages();
  // Short enough for the pill at the narrowest sidebar; screen readers hear the full summary.
  const summary = notice ? m(SHORT_SUMMARY[notice.action]({ count: notice.count })) : null;

  // Keeps the last text on screen while it fades out, then unmounts on transitionend.
  const [shownSummary, setShownSummary] = useState(summary);
  if (summary && summary !== shownSummary) setShownSummary(summary);
  const text = summary ?? shownSummary;
  if (!text) return null;

  return (
    <SidebarMenuItem data-sidebar-notice="undo" aria-hidden={!summary} inert={!summary}>
      <button
        type="button"
        onClick={undoLatestThreadAction}
        onTransitionEnd={(event) => {
          if (!summary && event.target === event.currentTarget) setShownSummary(null);
        }}
        className={cn(
          "transition-opacity duration-200 ease-out starting:opacity-0",
          !summary && "opacity-0",
        )}
      >
        <Undo2Icon aria-hidden />
        <span data-sidebar-notice-muted="">{text}</span>
        <span>{threadUndoLabel(keybindings, m)}</span>
      </button>
    </SidebarMenuItem>
  );
}
