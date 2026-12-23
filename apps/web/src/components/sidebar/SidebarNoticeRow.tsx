import { useRender } from "@base-ui/react/use-render";
import { useGT } from "gt-react";
import { createContext, type ReactElement, type ReactNode, use } from "react";
import { ChevronDownIcon, XIcon } from "~/classicIcons";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export type SidebarNoticeTone = "default" | "warning" | "error";

/** One temporary notice. `key` stays the same while its text changes, so progress never re-enters. */
export interface SidebarNotice {
  readonly key: string;
  readonly tone: SidebarNoticeTone;
  readonly row: ReactNode;
}

/** The control that reaches the other active notices, at the end of the row that shows. */
export const SidebarNoticeMoreContext = createContext<ReactNode>(null);

const TONE_CLASS_NAMES: Record<SidebarNoticeTone, { row: string; icon: string }> = {
  default: {
    row: "bg-sidebar-control-surface has-[[data-sidebar-notice-main]:hover]:bg-sidebar-row-hover",
    icon: "text-(--sidebar-icon-color)",
  },
  warning: {
    row: "bg-warning/12 has-[[data-sidebar-notice-main]:hover]:bg-warning/18",
    icon: "text-warning-foreground",
  },
  error: {
    row: "bg-destructive/12 has-[[data-sidebar-notice-main]:hover]:bg-destructive/18",
    icon: "text-destructive",
  },
};

/**
 * The one shape for updates, warnings and other temporary notices. Its box matches a thread row and
 * its icon sits over the first footer icon. Text wraps instead of truncating, and two lines fit the
 * row's height. Where the controls leave no room for a whole word, they move under the text.
 */
export function SidebarNoticeRow({
  tone,
  icon,
  label,
  detail,
  main,
  tooltip,
  action,
  dismiss,
}: {
  readonly tone: SidebarNoticeTone;
  readonly icon: ReactNode;
  readonly label: ReactNode;
  /** A short figure at the end of the row. */
  readonly detail?: ReactNode;
  /** What the row itself does: a button, a link or a popover trigger. */
  readonly main: ReactElement;
  readonly tooltip?: string;
  readonly action?: ReactNode;
  readonly dismiss?: { readonly label: string; readonly onClick: () => void };
}) {
  const more = use(SidebarNoticeMoreContext);
  const hasDetail = detail !== undefined && detail !== null;
  const control = useRender({
    render: main,
    props: {
      "data-sidebar-notice-main": "",
      className:
        "flex min-h-9 max-w-full flex-1 cursor-pointer items-center gap-2 rounded-lg py-0.5 ps-2 pe-1 text-start outline-none",
      children: (
        <>
          <span
            aria-hidden
            className={cn(
              "grid size-4 shrink-0 place-items-center [&_svg]:size-4",
              TONE_CLASS_NAMES[tone].icon,
            )}
          >
            {icon}
          </span>
          <span className="min-w-0 flex-1 wrap-break-word">{label}</span>
          {hasDetail ? (
            <span
              className={cn(
                "shrink-0 font-normal whitespace-nowrap text-muted-foreground tabular-nums",
                dismiss &&
                  "not-any-pointer-coarse:group-any-hover/notice:invisible not-any-pointer-coarse:group-has-[[data-sidebar-notice-dismiss]:focus-visible]/notice:invisible",
              )}
            >
              {detail}
            </span>
          ) : null}
        </>
      ),
    },
  });

  return (
    <div
      data-sidebar-notice={tone}
      className={cn(
        "group/notice relative flex flex-wrap items-center rounded-lg pe-1 ring-ring ring-inset has-[[data-sidebar-notice-main]:focus-visible]:ring-2 text-inbox-title leading-4 font-medium text-sidebar-foreground transition-opacity duration-200 ease-out starting:opacity-0",
        TONE_CLASS_NAMES[tone].row,
      )}
    >
      {tooltip === undefined ? control : <SharedTooltipTrigger render={control} label={tooltip} />}
      {action || dismiss || more ? (
        <div className="ms-auto flex min-h-6 shrink-0 items-center">
          {action ? <span className="shrink-0 pe-1">{action}</span> : null}
          {dismiss ? (
            // Takes the figure's place on hover, so the text keeps its room. Touch shows both.
            <span
              className={cn(
                "flex shrink-0 items-center",
                hasDetail &&
                  "not-any-pointer-coarse:pointer-events-none not-any-pointer-coarse:relative not-any-pointer-coarse:w-0 not-any-pointer-coarse:justify-end not-any-pointer-coarse:opacity-0 not-any-pointer-coarse:group-any-hover/notice:pointer-events-auto not-any-pointer-coarse:group-any-hover/notice:opacity-100 not-any-pointer-coarse:has-[:focus-visible]:opacity-100",
              )}
            >
              <SharedTooltipTrigger
                render={
                  <Button
                    data-sidebar-notice-dismiss=""
                    size="icon-micro"
                    variant="ghost-muted"
                    aria-label={dismiss.label}
                    onClick={dismiss.onClick}
                  />
                }
                label={dismiss.label}
              >
                <XIcon />
              </SharedTooltipTrigger>
            </span>
          ) : null}
          {more}
        </div>
      ) : null}
    </div>
  );
}

export function SidebarNoticeMoreButton({
  count,
  urgent,
  expanded,
  onToggle,
}: {
  readonly count: number;
  /** A warning or error is among the notices that do not show. */
  readonly urgent: boolean;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const label = expanded ? gt`Show less` : gt`Show more`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="micro"
          variant={urgent && !expanded ? "ghost-warning" : "ghost-muted"}
          aria-label={label}
          aria-expanded={expanded}
          onClick={onToggle}
        />
      }
      label={label}
    >
      {expanded ? <ChevronDownIcon /> : `+${count}`}
    </SharedTooltipTrigger>
  );
}
