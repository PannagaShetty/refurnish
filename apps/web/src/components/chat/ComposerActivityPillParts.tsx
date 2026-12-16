import { observeResize } from "~/lib/observeResize";
import "./ComposerActivityPill.css";

/** The pill's working spinner. Shared with the window-wide voice indicator, which draws the same pill. */
export function ActivitySpinner() {
  return (
    <span aria-hidden data-activity="spark">
      {Array.from({ length: 10 }, (_, i) => (
        <i key={i} style={{ transform: `rotate(${i * 36}deg)`, opacity: 0.22 + i * 0.086 }} />
      ))}
    </span>
  );
}

// Measure the natural content, never the animated frame. Its bottom stays pinned to the composer.
export function measurePill(content: HTMLDivElement | null) {
  const frame = content?.parentElement;
  if (!content || !frame) return;
  const measure = () => {
    frame.style.width = content.offsetWidth + "px";
    frame.style.height = content.offsetHeight + "px";
  };
  measure();
  return observeResize(content, measure);
}
