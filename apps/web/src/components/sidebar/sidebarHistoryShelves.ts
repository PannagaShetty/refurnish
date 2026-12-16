/**
 * Lets the command palette open the thread sidebar's Snoozed and Settled shelves. The sidebar
 * publishes how many threads each shelf holds and how to reveal one; the palette lists a shelf
 * only while it has threads and the sidebar is mounted to show it.
 */
export type SidebarHistoryShelf = "snoozed" | "settled";

export interface SidebarHistoryShelves {
  readonly snoozed: number;
  readonly settled: number;
  readonly reveal: ((shelf: SidebarHistoryShelf) => void) | null;
}

const EMPTY: SidebarHistoryShelves = { snoozed: 0, settled: 0, reveal: null };

let current = EMPTY;
const listeners = new Set<() => void>();

export function subscribeSidebarHistoryShelves(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readSidebarHistoryShelves(): SidebarHistoryShelves {
  return current;
}

/** Called by the mounted thread sidebar; the returned function withdraws what it published. */
export function publishSidebarHistoryShelves(next: SidebarHistoryShelves): () => void {
  current = next;
  for (const listener of listeners) listener();
  return () => {
    if (current !== next) return;
    current = EMPTY;
    for (const listener of listeners) listener();
  };
}
