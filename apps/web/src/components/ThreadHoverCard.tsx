import type { ComponentProps, ReactNode } from "react";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { TooltipPopup } from "./ui/tooltip";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

const HOVER_CARD_CLASS_NAME = "max-w-80 text-left whitespace-normal";

export function ThreadHoverCardPopup({ className, ...props }: ComponentProps<typeof TooltipPopup>) {
  return (
    <TooltipPopup {...props} variant="glass" className={cn(HOVER_CARD_CLASS_NAME, className)} />
  );
}

/** A thread hover card on `render`, drawn by the shared tooltip so a list of rows mounts none. */
export function ThreadHoverCardTrigger({
  card,
  side = "right",
  align = "start",
  sideOffset = 14,
  ...props
}: Omit<ComponentProps<typeof SharedTooltipTrigger>, "label" | "variant" | "className"> & {
  card: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      {...props}
      label={card}
      side={side}
      align={align}
      sideOffset={sideOffset}
      variant="glass"
      className={cn(HOVER_CARD_CLASS_NAME, "text-start")}
    />
  );
}

export function ThreadHoverCard({
  title,
  children,
  footer,
  compact = false,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={cn("flex min-w-0 max-w-80 flex-col px-1", compact ? "gap-1 py-1.5" : "gap-2 py-2")}
    >
      <div
        className={cn(
          "min-w-0 font-medium text-foreground",
          compact ? "line-clamp-2 text-inbox-title leading-snug" : "truncate text-xs leading-tight",
        )}
        dir={textDirection(title)}
      >
        {title}
      </div>
      <div
        className={cn(
          "grid text-xs text-muted-foreground",
          compact ? "min-w-0 gap-0.5 leading-snug empty:hidden" : "gap-1.5 pl-0.5",
        )}
      >
        {children}
      </div>
      {footer}
    </div>
  );
}
