import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { useLocalStorage } from "./hooks/useLocalStorage";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { useOwnerWindow } from "./lib/ownerWindow";

// The right panel can dock as a full-width strip below the sidebar and the chat.
// "auto" docks it while the window is portrait.

export const PANEL_POSITIONS = ["auto", "side", "bottom"] as const;
export type PanelPosition = (typeof PANEL_POSITIONS)[number];

const PANEL_POSITION_STORAGE_KEY = "refurnish:panel-position";
const PanelPositionSchema = Schema.Literals(PANEL_POSITIONS);

export function usePanelPosition() {
  return useLocalStorage<PanelPosition, PanelPosition>(
    PANEL_POSITION_STORAGE_KEY,
    "auto",
    PanelPositionSchema,
  );
}

export function useBottomDockEnabled(): boolean {
  const [position] = usePanelPosition();
  const portrait = useMediaQuery("(orientation: portrait)");
  return position === "bottom" || (position === "auto" && portrait);
}

let dockElement: HTMLElement | null = null;
const listeners = new Set<() => void>();

export function registerBottomDock(element: HTMLElement | null) {
  dockElement = element;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The mounted dock in the caller's window, or null when the panel sits beside the chat.
 * A thread pop-out has no dock, so its panel stays inline.
 */
export function useBottomDockTarget(): HTMLElement | null {
  const view = useOwnerWindow();
  const enabled = useBottomDockEnabled();
  const element = useSyncExternalStore(
    subscribe,
    () => dockElement,
    () => null,
  );
  if (!enabled || element === null || element.ownerDocument.defaultView !== view) return null;
  return element;
}
