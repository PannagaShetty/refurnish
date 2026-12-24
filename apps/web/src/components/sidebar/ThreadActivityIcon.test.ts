import { ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  resolveThreadActivity,
  resolveThreadActivityLabel,
  resolveThreadActivityStatusLabel,
  type ThreadActivityInput,
} from "./ThreadActivityIcon";

function makeThread(overrides: Partial<ThreadActivityInput> = {}): ThreadActivityInput {
  return {
    runningSubagentCount: 0,
    blockedOnThreadWait: false,
    runtime: null,
    pendingBackgroundTasks: [],
    ...overrides,
  };
}

const runningRuntime = {
  status: "running" as const,
  activeRunId: null,
  providerInstanceId: ProviderInstanceId.make("codex"),
  providerName: null,
  lastError: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("resolveThreadActivity", () => {
  it("prioritizes subagents over working and background commands", () => {
    const thread = makeThread({
      runningSubagentCount: 2,
      pendingBackgroundTasks: [{ taskId: "cmd-1", kind: "command", description: "vp test" }],
    });
    const activity = resolveThreadActivity(thread, "working");
    expect(activity).toEqual({ kind: "subagent", reason: "subagents", count: 2, working: true });
    expect(resolveThreadActivityLabel(activity)).toBe("Working, 2 subagents running");
  });

  it("handles singular and waiting subagent forms and thread waits", () => {
    const singleWorking = resolveThreadActivity(makeThread({ runningSubagentCount: 1 }), "working");
    expect(resolveThreadActivityLabel(singleWorking)).toBe("Working, 1 subagent running");

    const singleWaiting = resolveThreadActivity(makeThread({ runningSubagentCount: 1 }), "waiting");
    expect(resolveThreadActivityLabel(singleWaiting)).toBe("Waiting for 1 subagent");

    const multiWaiting = resolveThreadActivity(makeThread({ runningSubagentCount: 3 }), "waiting");
    expect(resolveThreadActivityLabel(multiWaiting)).toBe("Waiting for 3 subagents");

    const threadWait = resolveThreadActivity(
      makeThread({ blockedOnThreadWait: true, runtime: runningRuntime }),
      "waiting",
    );
    expect(threadWait).toEqual({ kind: "subagent", reason: "thread_wait" });
    expect(resolveThreadActivityLabel(threadWait)).toBe("Waiting for another thread");
  });

  it("prioritizes working over background commands", () => {
    const thread = makeThread({
      pendingBackgroundTasks: [{ taskId: "cmd-1", kind: "command", command: "vite dev" }],
    });
    expect(resolveThreadActivity(thread, "preparing")).toEqual({ kind: "working" });
    expect(resolveThreadActivity(thread, "working")).toEqual({ kind: "working" });
    expect(resolveThreadActivityLabel({ kind: "working" })).toBe("Working");
  });

  it("resolves awaited and unawaited background commands with description or command fallback", () => {
    const awaited = resolveThreadActivity(
      makeThread({
        pendingBackgroundTasks: [
          { taskId: "cmd-1", kind: "monitor", description: "Dev server" },
          { taskId: "cmd-2", kind: "command", command: "pnpm test", awaited: true },
        ],
      }),
      "waiting",
    );
    expect(awaited).toEqual({ kind: "command", awaited: true, detail: "pnpm test" });
    expect(resolveThreadActivityLabel(awaited)).toBe("Waiting for a background command: pnpm test");

    const running = resolveThreadActivity(
      makeThread({
        pendingBackgroundTasks: [
          { taskId: "cmd-3", kind: "background_task", description: "Indexer" },
        ],
      }),
      "ready",
    );
    expect(running).toEqual({ kind: "command", awaited: false, detail: "Indexer" });
    expect(resolveThreadActivityLabel(running)).toBe("Background command running: Indexer");

    const unnamed = resolveThreadActivity(
      makeThread({ pendingBackgroundTasks: [{ taskId: "cmd-4", kind: "command" }] }),
      "ready",
    );
    expect(resolveThreadActivityLabel(unnamed)).toBe("Background command running");
  });

  it("falls back to idle for ready or unexplained waiting states", () => {
    expect(resolveThreadActivity(makeThread(), "ready")).toEqual({ kind: "idle" });
    expect(resolveThreadActivity(makeThread(), "waiting")).toEqual({ kind: "idle" });
    expect(resolveThreadActivityLabel({ kind: "idle" })).toBe("Idle");
  });
});

describe("resolveThreadActivityStatusLabel", () => {
  it("replaces generic working/waiting labels and preserves attention/unread labels", () => {
    const subagent = {
      kind: "subagent" as const,
      reason: "subagents" as const,
      count: 2,
      working: false,
    };
    expect(
      resolveThreadActivityStatusLabel({
        activity: subagent,
        status: "waiting",
        baseStatusLabel: "Waiting",
      }),
    ).toBe("Waiting for 2 subagents");

    const command = { kind: "command" as const, awaited: false, detail: "Dev server" };
    expect(
      resolveThreadActivityStatusLabel({
        activity: command,
        status: "ready",
        baseStatusLabel: "Done",
      }),
    ).toBe("Done, Background command running: Dev server");

    expect(
      resolveThreadActivityStatusLabel({
        activity: command,
        status: "ready",
        baseStatusLabel: null,
      }),
    ).toBe("Background command running: Dev server");

    expect(
      resolveThreadActivityStatusLabel({
        activity: { kind: "idle" },
        status: "ready",
        baseStatusLabel: null,
      }),
    ).toBeNull();
  });
});
