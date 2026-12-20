import { T, useGT } from "gt-react";

import { CopyIcon } from "~/classicIcons";
import { type ClipboardTarget, useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { cn } from "~/lib/utils";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function PullRequestCopyableCode({
  value,
  target,
  copyLabel,
  copiedLabel,
  compactLabel,
  className,
  tooltipSide = "top",
  onError,
}: {
  readonly value: string;
  readonly target: ClipboardTarget;
  readonly copyLabel: string;
  readonly copiedLabel: string;
  readonly compactLabel?: string;
  readonly className?: string;
  readonly tooltipSide?: "top" | "bottom";
  readonly onError?: (error: Error) => void;
}) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target,
    timeout: 1600,
    ...(onError ? { onError } : {}),
  });
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className={cn(
              "relative grid w-fit min-w-0 max-w-full shrink cursor-pointer rounded px-1 py-0.5 text-left outline-none transition-colors pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:bg-accent/45 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
              compactLabel && "shrink-0 font-sans text-ink-muted",
              className,
            )}
            aria-label={isCopied ? copiedLabel : copyLabel}
            aria-description={compactLabel ? value : undefined}
            onClick={() => copyToClipboard(value)}
          />
        }
      >
        <span
          className={cn(
            "col-start-1 row-start-1 min-w-0 truncate transition-opacity duration-150 motion-reduce:transition-none",
            compactLabel && "inline-flex items-center gap-1",
            isCopied ? "opacity-0" : "opacity-100",
          )}
        >
          {compactLabel ? (
            <>
              <CopyIcon aria-hidden className="size-3.5 shrink-0" />
              {compactLabel}
            </>
          ) : (
            <code>{value}</code>
          )}
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "col-start-1 row-start-1 truncate text-center transition-opacity duration-150 motion-reduce:transition-none",
            isCopied ? "opacity-100" : "opacity-0",
          )}
        >
          <T>Copied</T>
        </span>
      </TooltipTrigger>
      <TooltipPopup variant="code" side={tooltipSide}>
        {`${isCopied ? gt`Copied` : copyLabel}: ${value}`}
      </TooltipPopup>
    </Tooltip>
  );
}
