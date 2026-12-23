import { useSyncExternalStore } from "react";

/**
 * Unread results stop lifting in the sidebar the first time the app is used after a six hour gap;
 * their threads keep their read state. Stored in localStorage under `classic:sidebar:unread-expiry`
 * as `{ lastActiveAt, expiredBefore }` in epoch ms.
 */
const STORAGE_KEY = "classic:sidebar:unread-expiry";
export const UNREAD_EXPIRY_GAP_MS = 6 * 60 * 60 * 1000;
// Activity is written at most this often; a gap is hours long, so a minute is precise enough.
const ACTIVITY_WRITE_INTERVAL_MS = 60 * 1000;

interface UnreadExpiryState {
  readonly lastActiveAt: number;
  readonly expiredBefore: number;
}

function readStored(): UnreadExpiryState | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "lastActiveAt" in parsed &&
      "expiredBefore" in parsed &&
      typeof parsed.lastActiveAt === "number" &&
      typeof parsed.expiredBefore === "number"
    ) {
      return { lastActiveAt: parsed.lastActiveAt, expiredBefore: parsed.expiredBefore };
    }
  } catch {
    // Storage can be blocked; the list then treats every unread result as unread.
  }
  return null;
}

function writeStored(next: UnreadExpiryState) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Kept in memory for this session.
  }
}

let state: UnreadExpiryState | null = null;
const listeners = new Set<() => void>();

function current(): UnreadExpiryState {
  state ??= readStored() ?? { lastActiveAt: Date.now(), expiredBefore: 0 };
  return state;
}

/** Records use of the app. After a gap of six hours or more, unread results stop lifting. */
export function noteUnreadExpiryActivity(now = Date.now()) {
  // Another window may have written since this one last looked.
  const stored = readStored();
  const previous = stored ?? current();
  if (now - previous.lastActiveAt >= UNREAD_EXPIRY_GAP_MS) {
    state = { lastActiveAt: now, expiredBefore: now };
    writeStored(state);
    for (const listener of listeners) listener();
    return;
  }
  const changed = previous.expiredBefore !== current().expiredBefore;
  if (now - previous.lastActiveAt >= ACTIVITY_WRITE_INTERVAL_MS || stored === null) {
    state = { ...previous, lastActiveAt: now };
    writeStored(state);
  } else {
    state = previous;
  }
  if (changed) for (const listener of listeners) listener();
}

/** Listens for use of the app while the sidebar is mounted. Opening the app counts as use. */
export function trackUnreadExpiryActivity(target: Window): () => void {
  const onActivity = () => {
    if (target.document.visibilityState === "visible") noteUnreadExpiryActivity();
  };
  onActivity();
  const options = { capture: true, passive: true } as const;
  target.addEventListener("pointerdown", onActivity, options);
  target.addEventListener("keydown", onActivity, options);
  target.addEventListener("focus", onActivity, options);
  target.document.addEventListener("visibilitychange", onActivity, options);
  return () => {
    target.removeEventListener("pointerdown", onActivity, options);
    target.removeEventListener("keydown", onActivity, options);
    target.removeEventListener("focus", onActivity, options);
    target.document.removeEventListener("visibilitychange", onActivity, options);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => current().expiredBefore;

/** Epoch ms before which a finished or woken thread no longer counts as unread in the list. */
export function useUnreadExpiredBefore(): number {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * Whether someone marked the thread unread by hand, which rewinds its visit to exactly 1ms before
 * the latest run finished. Such a mark never expires; only opening the thread clears it.
 */
export function isMarkedUnread(
  lastVisitedAt: string | null | undefined,
  completedAt: string | null | undefined,
): boolean {
  return Date.parse(lastVisitedAt ?? "") === Date.parse(completedAt ?? "") - 1;
}

/** Whether a result that arrived at `at` still counts as unread in the sidebar list. */
export function isListedUnread(at: string | null | undefined, expiredBefore: number): boolean {
  const ms = Date.parse(at ?? "");
  return Number.isNaN(ms) || ms > expiredBefore;
}
