import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { derivePendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import type { ScopedThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { useChildThreadInputs, useQuietThreadProjection } from "../../state/entities";

// A detail line shows one line of text, so a long reply or error is cut before it reaches the DOM.
const ASK_LINE_MAX_LENGTH = 160;

/** The first line of a reply, error or ask that reads as text, without the markdown that starts it. */
export function firstTextLine(text: string | null | undefined): string | null {
  if (!text) return null;
  for (const raw of text.split("\n")) {
    if (raw.trimStart().startsWith("```")) continue;
    const line = raw
      .replace(/^[\s#>*+|`-]+/, "")
      .replaceAll("**", "")
      .replaceAll("`", "")
      .trim();
    if (line.length > 0) return line.slice(0, ASK_LINE_MAX_LENGTH);
  }
  return null;
}

/**
 * What a thread waits on the user for, in the words of the request itself: the secret's label,
 * the command or change to approve, or the question. Null when the loaded detail holds none.
 */
export function pendingAskText(
  projection: Pick<ThreadStructure, "runtimeRequests" | "turnItems"> | null,
): string | null {
  if (projection === null) return null;
  const secret = projection.turnItems.findLast(
    (item) => item.type === "secret_request" && item.secretStatus === "pending",
  );
  if (secret?.type === "secret_request") return firstTextLine(secret.label);
  const { approvals, userInputs } = derivePendingThreadRequests(projection);
  const newest = <T extends { readonly createdAt: string }>(items: ReadonlyArray<T>) =>
    items.reduce<T | null>(
      (latest, item) => (latest === null || item.createdAt > latest.createdAt ? item : latest),
      null,
    );
  const approval = newest(approvals);
  const input = newest(userInputs);
  if (approval && (!input || approval.createdAt >= input.createdAt)) {
    return firstTextLine(approval.detail) ?? firstTextLine(approval.reason);
  }
  return firstTextLine(input?.questions[0]?.question);
}

export interface ThreadAsk {
  /** The ask itself, or null while the detail that holds it has not loaded. */
  readonly text: string | null;
  /** Set when the ask is a subagent's, carried by this parent row. */
  readonly childTitle: string | null;
}

/**
 * The ask a sidebar row shows on its second line. A thread's own ask wins; otherwise the newest
 * ask of a subagent, side chat or delegated task under it, named by that child's title. Reads the
 * asking thread's detail only while `enabled`, so only rows that need the user subscribe.
 */
export function useThreadAsk(input: {
  readonly threadRef: ScopedThreadRef;
  readonly enabled: boolean;
  readonly ownAsk: boolean;
  readonly childAsk: boolean;
}): ThreadAsk | null {
  const children = useChildThreadInputs(
    input.enabled && !input.ownAsk && input.childAsk ? input.threadRef : null,
  );
  const askedAt = (thread: (typeof children)[number]) => {
    const request = thread.source.pendingRuntimeRequest;
    return request ? DateTime.toEpochMillis(request.createdAt) : 0;
  };
  const child =
    children.length === 0
      ? null
      : children.reduce((latest, candidate) =>
          askedAt(candidate) > askedAt(latest) ? candidate : latest,
        );
  const askingRef = !input.enabled
    ? null
    : input.ownAsk
      ? input.threadRef
      : child
        ? scopeThreadRef(child.environmentId, child.id)
        : null;
  const projection = useQuietThreadProjection(askingRef)?.projection ?? null;
  if (askingRef === null) return null;
  return {
    text: pendingAskText(projection),
    childTitle: input.ownAsk ? null : (child?.title ?? null),
  };
}
