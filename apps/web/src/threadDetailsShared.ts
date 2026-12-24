import { useSyncExternalStore } from "react";

// When shared, the thread details card has one open state for every thread instead of one
// per thread. rightPanelStore reads and writes it through these functions.

const SHARED_STORAGE_KEY = "refurnish:thread-details-shared";
const OPEN_STORAGE_KEY = "refurnish:thread-details-open";

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch (error) {
    console.error("Could not persist thread details sharing.", error);
  }
}

let shared: boolean | undefined;
let open: boolean | null | undefined;
const listeners = new Set<() => void>();

export function isThreadDetailsShared(): boolean {
  shared ??= readStorage(SHARED_STORAGE_KEY) === "true";
  return shared;
}

export function setThreadDetailsShared(next: boolean) {
  shared = next;
  // Each switch starts from the "Open thread details by default" setting.
  open = null;
  writeStorage(SHARED_STORAGE_KEY, next ? "true" : null);
  writeStorage(OPEN_STORAGE_KEY, null);
  for (const listener of listeners) listener();
}

export function sharedThreadDetailsOpen(startOpen: boolean): boolean {
  if (open === undefined) {
    const stored = readStorage(OPEN_STORAGE_KEY);
    open = stored === null ? null : stored === "true";
  }
  return open ?? startOpen;
}

export function setSharedThreadDetailsOpen(next: boolean) {
  open = next;
  writeStorage(OPEN_STORAGE_KEY, next ? "true" : "false");
}

export function useThreadDetailsShared(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    isThreadDetailsShared,
    () => false,
  );
}
