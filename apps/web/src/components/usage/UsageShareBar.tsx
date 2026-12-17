import { formatPercent } from "@t3tools/shared/usageFormat";
import { useLocale, useMessages, type Msg } from "gt-react";
import type { ReactNode } from "react";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export interface ShareSegment {
  readonly label: string | Msg;
  readonly value: number;
  readonly color: string;
}

/** A thin bar split by share, with its figures as a legend under it. */
export function UsageShareBar({
  label,
  segments,
  format,
  aside,
}: {
  readonly label: string;
  readonly segments: readonly ShareSegment[];
  readonly format: (value: number) => string;
  readonly aside?: ReactNode;
}) {
  const m = useMessages();
  const locale = useLocale();
  const visible = segments.filter((segment) => segment.value > 0);
  const total = visible.reduce((sum, segment) => sum + segment.value, 0);
  if (total <= 0) return null;

  return (
    <div data-usage-share="">
      <div data-usage-share-head="">
        <span>{label}</span>
        {aside}
      </div>
      {/* The legend below carries every figure; the bar's tooltips are pointer-only. */}
      <div aria-hidden data-usage-share-bar="">
        {visible.map((segment) => (
          <SharedTooltipTrigger
            key={m(segment.label)}
            render={
              <span
                // Grow by percent share: flex-grow values summing under 1 leave part of the track empty.
                style={{ flex: `${(segment.value / total) * 100} 1 0`, background: segment.color }}
              />
            }
            label={
              <>
                {m(segment.label)} · {format(segment.value)} ·{" "}
                {formatPercent(segment.value / total, undefined, locale)}
              </>
            }
          />
        ))}
      </div>
      <ul aria-label={label} data-usage-share-legend="">
        {visible.map((segment) => (
          <li key={m(segment.label)}>
            <span aria-hidden data-usage-share-swatch="" style={{ background: segment.color }} />
            <span data-usage-muted="">{m(segment.label)}</span> <span>{format(segment.value)}</span>
            <span className="sr-only">
              , {formatPercent(segment.value / total, undefined, locale)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
