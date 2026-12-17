import { RegistryContext } from "@effect/atom-react";
import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  UsageLimitSourceId,
  type UsageProviderKind,
} from "@t3tools/contracts";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";
import type { MergedUsage } from "@t3tools/shared/usageMerge";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  mutateProviderInstance: vi.fn(),
  config: null as unknown,
}));

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      configValueAtom: (() => state.config) as never,
      mutateProviderInstance: "mutateProviderInstance" as never,
    },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: "mutateProviderInstance") => state[command]) as never,
}));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { UsageAccessQuestion, type UsageAccessPrompt } from "./UsageAccessDialog";
import { UsageMeters } from "./UsageMeters";
import { UsageSpend } from "./UsageSpend";
import "./UsagePane.css";

const environmentId = EnvironmentId.make("primary");
const prompt = (driver: string): UsageAccessPrompt => ({
  environmentId,
  environmentLabel: "cups",
  instanceId: ProviderInstanceId.make(driver),
  driver: ProviderDriverKind.make(driver),
});

it("says what each agent's access reads and saves only the agents left on", async () => {
  state.config = Atom.make({ settings: { providerInstances: {} } });
  state.mutateProviderInstance.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsageAccessQuestion prompts={[prompt("claudeAgent"), prompt("codex")]} />
    </RegistryContext.Provider>,
  );
  await expect.element(screen.getByText("Session history and sign-in")).toBeVisible();
  await expect.element(screen.getByText("Session history", { exact: true })).toBeVisible();

  await screen.getByRole("switch", { name: /Codex/ }).click();
  await screen.getByRole("button", { name: "Allow", exact: true }).click();
  await vi.waitFor(() => expect(state.mutateProviderInstance).toHaveBeenCalledTimes(2));

  const saved = state.mutateProviderInstance.mock.calls.map(
    ([call]) => call.input.providerInstanceMutation.instance,
  );
  expect(saved).toEqual([
    { driver: "claudeAgent", usageAccess: "allowed" },
    { driver: "codex", usageAccess: "denied" },
  ]);
});

// Limits as meters, with hub accounts standing in for real logins: one row per provider however
// many accounts it pools, the picker's 20% and 10% thresholds, a card per segment.
const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const hours = (count: number) => new Date(NOW + count * 3_600_000).toISOString();
const weekly = (left: number, resetHours: number) => ({
  id: "weekly",
  kind: "weekly" as const,
  label: "Weekly",
  usedPercent: 100 - left,
  windowDurationMins: 7 * 24 * 60,
  resetsAt: hours(resetHours),
});
const session = (left: number) => ({
  id: "session",
  kind: "session" as const,
  label: "Session",
  usedPercent: 100 - left,
  windowDurationMins: 5 * 60,
  resetsAt: hours(3),
});
type Account = readonly [email: string, left: number, resetHours: number];
const limitFixture = (providers: Record<string, readonly Account[]>): LimitPresentations =>
  new Map([
    [
      environmentId,
      {
        entry: { target: { label: "cups" } },
        serverConfig: {
          providers: [],
          usageLimitSources: [
            {
              id: UsageLimitSourceId.make("hub"),
              kind: "cliproxy" as const,
              label: "hub",
              checkedAt: new Date(NOW).toISOString(),
              accounts: Object.entries(providers).flatMap(([driver, accounts]) =>
                accounts.map(([email, left, resetHours]) => ({
                  id: `${driver}:${email}`,
                  driver: ProviderDriverKind.make(driver),
                  email,
                  usageLimits: {
                    checkedAt: new Date(NOW).toISOString(),
                    windows: [session(Math.min(100, left + 30)), weekly(left, resetHours)],
                  },
                })),
              ),
            },
          ],
        },
      },
    ],
  ]);

const FOUR_ACCOUNTS = {
  codex: [["me@example.com", 0, 54]],
  claudeAgent: [["me@example.com", 50, 124]],
  antigravity: [
    ["ma@example.com", 0, 27],
    ["as@example.com", 19, 107],
  ],
} satisfies Record<string, readonly Account[]>;
const TWELVE_ACCOUNTS = {
  codex: [
    ["me@example.com", 0, 54],
    ["ce@example.com", 35, 73],
    ["rt@example.com", 80, 129],
    ["jl@example.com", 100, 164],
  ],
  claudeAgent: [
    ["me@example.com", 50, 124],
    ["ae@example.com", 12, 32],
    ["ko@example.com", 90, 154],
    ["dv@example.com", 70, 98],
  ],
  antigravity: [
    ["ma@example.com", 0, 27],
    ["as@example.com", 19, 107],
    ["jk@example.com", 64, 146],
    ["rd@example.com", 100, 167],
  ],
} satisfies Record<string, readonly Account[]>;

const DAYS = Array.from({ length: 30 }, (_, index) =>
  new Date(NOW - (29 - index) * 86_400_000).toISOString().slice(0, 10),
);
function spendFixture(): MergedUsage {
  const providers: readonly [UsageProviderKind, number, number][] = [
    ["claude", 252.5, 1_060_000_000],
    ["codex", 118.4, 612_000_000],
    ["antigravity", 41.9, 168_000_000],
  ];
  const weight = (day: number) => 0.4 + ((day * 7) % 11) / 10 + (day === 22 ? 1.5 : 0);
  const totalWeight = DAYS.reduce((sum, _, day) => sum + weight(day), 0);
  const daily = DAYS.map((day, index) => {
    const byProvider = new Map(
      providers.map(([provider, cost, tokens]) => [
        provider,
        {
          costUsd: (cost * weight(index)) / totalWeight,
          totalTokens: (tokens * weight(index)) / totalWeight,
        },
      ]),
    );
    const values = [...byProvider.values()];
    return {
      day,
      byProvider,
      costUsd: values.reduce((sum, entry) => sum + entry.costUsd, 0),
      totalTokens: values.reduce((sum, entry) => sum + entry.totalTokens, 0),
    };
  });
  const costUsd = providers.reduce((sum, [, cost]) => sum + cost, 0);
  const totalTokens = providers.reduce((sum, [, , tokens]) => sum + tokens, 0);
  const tokens = {
    uncachedInputTokens: 0,
    cachedInputTokens: 0,
    cacheCreationTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
  };
  return {
    costUsd,
    ...tokens,
    totalTokens,
    records: 900,
    sessions: 120,
    providers: providers.map(([provider, cost, providerTokens]) => ({
      provider,
      costUsd: cost,
      totalTokens: providerTokens,
      records: 300,
      sessions: 40,
      costShare: cost / costUsd,
      tokenShare: providerTokens / totalTokens,
    })),
    models: providers.map(([provider, cost, providerTokens]) => ({
      model: `${provider}-model`,
      provider,
      costUsd: cost,
      totalTokens: providerTokens,
      tokens,
      records: 300,
      unpricedRecords: 0,
      unpricedTokens: 0,
      costShare: cost / costUsd,
      tokenShare: providerTokens / totalTokens,
    })),
    daily,
    hourly: [],
    costQuality: {
      providerReportedShare: 0,
      modelPricedShare: 1,
      unpricedShare: 0,
      cacheSavingsUsd: 1206,
    },
    categoryCost: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, unsplit: costUsd },
    speedCost: { standard: costUsd, fast: 0, ultrafast: 0, premium: 0 },
    duplicateSources: [],
    contributingEnvironments: [environmentId],
    contractMismatches: [],
  };
}

async function renderUsage(providers: Record<string, readonly Account[]>) {
  state.config = Atom.make({ settings: { providerInstances: {} } });
  const container = document.createElement("div");
  container.style.width = "760px";
  return render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <div data-usage-pane="" className="bg-background text-foreground">
        <div data-usage-column="">
          <section data-usage-section="">
            <UsageMeters presentations={limitFixture(providers)} now={NOW} />
          </section>
          <section data-usage-section="">
            <UsageSpend
              merged={spendFixture()}
              periods={{ keys: DAYS, resolution: "day", timeZone: "UTC", hour12: false }}
              onSetPrice={() => {}}
            />
          </section>
        </div>
      </div>
    </RegistryContext.Provider>,
    { container },
  );
}

it("draws four accounts as one meter per provider with the picker's thresholds", async () => {
  await using screen = await renderUsage(FOUR_ACCOUNTS);
  const rows = screen.container.querySelectorAll("[data-usage-meter-row]");
  expect(rows).toHaveLength(3);
  expect(screen.container.querySelectorAll("[data-usage-meter] [data-usage-segment]")).toHaveLength(
    4,
  );
  const figure = (index: number) => rows[index]!.querySelector("[data-usage-meter-figure]")!;
  // Codex is out. Claude has half left with three quarters of the week to go, so it is ahead of
  // pace, which the picker warns about too. Gemini pools 0% and 19% to 10%, the error threshold.
  expect(figure(0).textContent).toContain("0%");
  expect(figure(0).getAttribute("data-usage-tone")).toBe("error");
  expect(figure(1).textContent).toContain("50%");
  expect(figure(1).getAttribute("data-usage-tone")).toBe("warning");
  expect(figure(2).textContent).toContain("10%");
  expect(figure(2).getAttribute("data-usage-tone")).toBe("error");
  // Two accounts on one provider each keep their own tag and percent inline.
  await expect.element(screen.getByText("AE").first()).toBeVisible();
  expect(rows[2]!.querySelectorAll("[data-usage-segment-label]")).toHaveLength(2);
  // A single account repeats the row's number, so its segment carries no label.
  expect(rows[1]!.querySelectorAll("[data-usage-segment-label]")).toHaveLength(0);
  expect(rows[1]!.querySelector("[data-usage-pace]")).not.toBeNull();

  await screen.getByRole("button", { name: /^AE: 19% left/ }).hover();
  const card = page.getByText("Even pace");
  await expect.element(card).toBeVisible();

  const spend = screen.container.querySelector("[data-usage-spend]")!;
  expect(spend.querySelectorAll("[data-usage-stats] > div")).toHaveLength(3);
  expect(spend.querySelectorAll("[data-usage-heat-row]")).toHaveLength(3);
  expect(spend.querySelectorAll("[data-usage-heat-row] [data-usage-cell]")).toHaveLength(90);
  await expect.element(screen.getByText("$412.80")).toBeVisible();
});

it("keeps twelve accounts on three rows and opens one provider's windows at a time", async () => {
  await using screen = await renderUsage(TWELVE_ACCOUNTS);
  expect(screen.container.querySelectorAll("[data-usage-meter-row]")).toHaveLength(3);
  expect(screen.container.querySelectorAll("[data-usage-meter] [data-usage-segment]")).toHaveLength(
    12,
  );
  for (const name of ["Codex", "Claude", "Antigravity"]) {
    const head = screen.getByRole("button", { name: new RegExp(name) }).first();
    await expect.element(head).toBeVisible();
  }
  const heads = screen.container.querySelectorAll<HTMLButtonElement>("[data-usage-meter-head]");
  heads[0]!.click();
  await vi.waitFor(() =>
    expect(screen.container.querySelectorAll("[data-usage-meter-detail]")).toHaveLength(1),
  );
  expect(screen.container.querySelector("[data-usage-window-line]")?.textContent).toContain(
    "Session",
  );
  heads[1]!.click();
  await vi.waitFor(() => expect(heads[1]!.getAttribute("aria-expanded")).toBe("true"));
  expect(heads[0]!.getAttribute("aria-expanded")).toBe("false");
  expect(screen.container.querySelectorAll("[data-usage-meter-detail]")).toHaveLength(1);
});
