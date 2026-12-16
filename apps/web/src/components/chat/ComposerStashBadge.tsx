import { useGT } from "gt-react";
import { memo } from "react";

import { cn } from "~/lib/utils";

/** Opens the stash from its notice in the composer's status line, showing how many are kept. */
export const ComposerStashButton = memo(function ComposerStashButton(props: {
  count: number;
  menuOpen: boolean;
  /** Bumped per stash; each new key replays the pulse. 0 means never pulsed. */
  pulseKey: number;
  onToggleMenu: () => void;
}) {
  const gt = useGT();
  const pulsed = props.pulseKey > 0;
  return (
    <button
      type="button"
      data-prompt-stash-badge="true"
      data-composer-status-count=""
      aria-label={gt`Stashed prompts: ${{ count: props.count }}. Open stash.`}
      aria-expanded={props.menuOpen}
      className={cn(
        props.menuOpen && "pointer-events-none text-foreground",
        // The button keeps its identity (focus, hover) across stashes. Swapping between two
        // identical keyframes restarts its animation instead.
        pulsed &&
          (props.pulseKey % 2 === 0 ? "animate-stash-pulse-row-alt" : "animate-stash-pulse-row"),
      )}
      onPointerDown={(event) => event.preventDefault()}
      onClick={props.onToggleMenu}
    >
      <span
        // Remounting the count per stash restarts its CSS pulse; no timer has to end it.
        key={props.pulseKey}
        className={cn(
          pulsed &&
            "animate-stash-pulse-count transition-[opacity,translate] duration-180 ease-out starting:translate-y-0.5 starting:opacity-0 motion-reduce:transition-none",
        )}
      >
        {props.count}
      </span>
    </button>
  );
});
