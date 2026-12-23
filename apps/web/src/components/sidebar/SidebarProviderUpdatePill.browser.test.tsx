import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, fakeTimers, render } from "../../../test/render";
import { useProviderUpdateNotice } from "./SidebarProviderUpdatePill";

const state = vi.hoisted(() => ({ providers: [] as ServerProvider[] }));
vi.mock("@effect/atom-react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@effect/atom-react")>()),
  useAtomValue: () => state.providers,
}));
vi.mock("../../state/server", () => ({ primaryServerProvidersAtom: {} }));

const ProviderUpdateNotice = ({ covered = false }: { covered?: boolean }) =>
  useProviderUpdateNotice(covered)?.row ?? null;

const checkedAt = "2026-10-19T03:00:00.000Z";

function provider(status: "running" | "succeeded" | "failed"): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make("claude"),
    driver: ProviderDriverKind.make("claudeAgent"),
    enabled: true,
    installed: true,
    version: "2.1.303",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    updateState: {
      status,
      startedAt: checkedAt,
      finishedAt: status === "running" ? null : "2026-10-19T04:00:00.000Z",
      message: status === "failed" ? "Update failed." : "Provider updated.",
      output: null,
    },
  };
}

function setup(providers: ServerProvider[]) {
  state.providers = providers;
}

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("useProviderUpdateNotice", () => {
  it("replaces a finished update's spinner with success, then dismisses it", async () => {
    setup([provider("running")]);
    await using screen = await render(<ProviderUpdateNotice />);
    using _timers = fakeTimers();
    expect(screen.container.querySelector('[role="status"]')).not.toBeNull();

    setup([provider("succeeded")]);
    await screen.rerender(<ProviderUpdateNotice />);
    expect(screen.container.textContent).toContain("Claude updated: v2.1.303");
    expect(screen.container.querySelector('[role="status"]')).toBeNull();

    await advance(3_000);
    expect(screen.container.textContent).toBe("");
  });

  it("leaves an update inside an update everything run to the run, also after it ends", async () => {
    setup([provider("running")]);
    await using screen = await render(<ProviderUpdateNotice covered />);
    expect(screen.container.textContent).toBe("");

    setup([provider("failed")]);
    await screen.rerender(<ProviderUpdateNotice covered />);
    await screen.rerender(<ProviderUpdateNotice />);
    expect(screen.container.textContent).toBe("");
  });
});
