import { type ComponentProps, type ReactNode, useId } from "react";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "../../hooks/useLocalStorage";

import { cn } from "../../lib/utils";

export function ThreadDetailsSection({
  headingId,
  title,
  actions,
  separated = true,
  showHeading = true,
  children,
  ...props
}: Omit<ComponentProps<"section">, "className" | "style" | "title" | "aria-labelledby"> & {
  headingId: string;
  title: string;
  actions?: ReactNode;
  separated?: boolean;
  showHeading?: boolean;
}) {
  const bodyId = useId();
  const [collapsed, setCollapsed] = useLocalStorage(
    "thread-details:collapsed:" + headingId,
    false,
    Schema.Boolean,
  );
  return (
    <section
      {...props}
      data-details-heading={showHeading || undefined}
      aria-labelledby={showHeading ? headingId : undefined}
      aria-label={showHeading ? undefined : title}
      // A section with header actions can still be useful without any rows.
      className={cn(
        "px-2 pt-2 pb-2.5",
        !actions && "has-[>div:last-child:empty]:hidden",
        separated && "border-border/65 [section:not(:has(>div:last-child:empty))~&]:border-t",
      )}
    >
      <div
        className={cn(
          "mb-1 flex min-h-8 min-w-0 items-center justify-between gap-2 px-2.5",
          !showHeading && "hidden",
        )}
      >
        <h3
          id={headingId}
          className="flex min-w-0 flex-1 text-sm font-medium text-muted-foreground select-none"
        >
          <button
            type="button"
            className="h-7 w-full cursor-pointer truncate rounded-md text-start hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-controls={bodyId}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            {title}
          </button>
        </h3>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      <div id={bodyId} data-details-body hidden={showHeading && collapsed} className="empty:hidden">
        {children}
      </div>
    </section>
  );
}
