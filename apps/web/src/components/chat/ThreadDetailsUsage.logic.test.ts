import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageLimits,
  type UsageLimitSourceSnapshot,
  UsageLimitSourceId,
  USAGE_CONTRACT_VERSION,
} from "@t3tools/contracts";
import { mergeUsage, type MergedUsage, type ModelTotals } from "@t3tools/shared/usageMerge";
import { describe, expect, it } from "vite-plus/test";

import {
  collectLimitRows,
  costAnswer,
  limitsAnswer,
  tokensAnswer,
  type LimitsEmptyReason,
  type UsageDataState,
} from "../usage/usageAnswers";
import { poolSources, resolveThreadDetailsLimits } from "./ThreadDetailsUsage.logic";

const now = Date.parse("2026-10-30T12:00:00.000Z");
const checkedAt = "2026-10-30T11:59:00.000Z";
const claude = ProviderDriverKind.make("claudeAgent");
const codex = ProviderDriverKind.make("codex");
const instanceId = ProviderInstanceId.make("claudeAgent");

function limitsAt(usedPercent: number): ServerProviderUsageLimits {
  return {
    checkedAt,
    windows: [
      {
        id: "five_hour",
        kind: "session",
        label: "Session",
        usedPercent,
        windowDurationMins: 300,
        resetsAt: "2026-10-30T13:17:00.000Z",
      },
    ],
  };
}

const unsupported: ServerProviderUsageLimits = {
  checkedAt,
  windows: [],
  unavailable: { reason: "unsupported" },
};

function claudeInstance(usageLimits: ServerProviderUsageLimits): ServerProvider {
  return {
    instanceId,
    driver: claude,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: {
      status: "authenticated",
      type: "customEndpoint",
      label: "Custom API endpoint",
      endpoint: "http://127.0.0.1:8317",
    },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits,
  };
}

interface HubAccountInput {
  readonly id: string;
  readonly driver?: ProviderDriverKind;
  readonly models?: readonly string[];
  readonly limits: ServerProviderUsageLimits;
}

function hub(
  label: string,
  accounts: readonly HubAccountInput[],
  origin = "http://127.0.0.1:8317",
): UsageLimitSourceSnapshot {
  return {
    id: UsageLimitSourceId.make(label),
    kind: "cliproxy",
    label,
    origin,
    checkedAt,
    accounts: accounts.map((account) => ({
      id: account.id,
      driver: account.driver ?? claude,
      ...(account.models ? { models: account.models } : {}),
      usageLimits: account.limits,
    })),
  };
}

function shown(
  own: ServerProviderUsageLimits,
  sources: readonly UsageLimitSourceSnapshot[],
  model: string | null,
) {
  const resolved = resolveThreadDetailsLimits(
    instanceId,
    model,
    [claudeInstance(own)],
    sources,
    now,
  );
  if (resolved?.kind !== "pool") return resolved;
  return {
    kind: resolved.kind,
    rows: resolved.windows.map((window) => ({
      label: window.label,
      left: window.remainingPercent,
      accounts: window.members.length,
      from: poolSources(window),
    })),
  };
}

describe("resolveThreadDetailsLimits", () => {
  it("pools only the accounts the hub routes the model to, even of another driver", () => {
    const sources = [
      hub("Hub", [
        { id: "a.json", models: ["claude-opus-5-5"], limits: limitsAt(10) },
        { id: "c.json", driver: codex, models: ["gpt-5.6-sol"], limits: limitsAt(30) },
      ]),
    ];
    expect(shown(unsupported, sources, "gpt-5.6-sol[1m]")).toEqual({
      kind: "pool",
      rows: [{ label: "Session", left: 70, accounts: 1, from: { hubs: ["Hub"], signedIn: false } }],
    });
  });
});

// The Usage page's first lines read limits through `limitReading` too, so their cases live here.
const HOUR = 3_600_000;
const environment = EnvironmentId.make("local");

function weekly(left: number, resetsInMs: number): ServerProviderUsageLimits {
  return {
    checkedAt,
    windows: [
      {
        id: "seven_day",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 100 - left,
        windowDurationMins: 7 * 24 * 60,
        resetsAt: new Date(now + resetsInMs).toISOString(),
      },
    ],
  };
}

function account(
  id: string,
  driver: ProviderDriverKind,
  displayName: string,
  limits: ServerProviderUsageLimits,
  email?: string,
): ServerProvider {
  const base = claudeInstance(limits);
  return {
    ...base,
    instanceId: ProviderInstanceId.make(id),
    driver,
    displayName,
    auth: { ...base.auth, ...(email ? { email } : {}) },
  };
}

function limitsLine(providers: readonly ServerProvider[], showUsed = false) {
  const presentations = new Map([
    [environment, { entry: { target: { label: "This Mac" } }, serverConfig: { providers } }],
  ]);
  const rows = collectLimitRows(presentations, now, showUsed, (driver) => String(driver));
  return limitsAnswer({ rows }, { now, showUsed, locale: "en-US" });
}

const gemini = ProviderDriverKind.make("antigravity");
const claudeAt = (left: number, resetsIn = 124 * HOUR) =>
  account("claude", claude, "Claude", weekly(left, resetsIn), "maria@example.com");
const astraAt = (left: number) => account("astra", codex, "GPT 6.3 Astra", weekly(left, 54 * HOUR));

describe("usage page limit answers", () => {
  it("names the account with the most left and what is low or out (her accounts today)", () => {
    expect(
      limitsLine([
        claudeAt(50),
        astraAt(0),
        account("ma", gemini, "Gemini 4", weekly(0, 27 * HOUR), "maria@antigravity.dev"),
        account("as", gemini, "Gemini 4", weekly(19, 107 * HOUR), "alex@studio.dev"),
      ]),
    ).toEqual({
      line: "Claude has 50% of its week left.",
      detail: "Gemini 4 MA and GPT 6.3 Astra are out. Gemini 4 AS is at 19%.",
    });
  });

  it("gives one account its window and reset", () => {
    expect(limitsLine([claudeAt(50)])).toEqual({
      line: "Claude has 50% of its week left.",
      detail: "It resets in 5d 4h.",
    });
    expect(limitsLine([claudeAt(15)]).line).toBe("Claude is down to 15% of its week.");
    expect(limitsLine([claudeAt(0, 54 * HOUR)])).toEqual({
      line: "Claude is out of its week.",
      detail: "It's back in 2d 6h.",
    });
    expect(limitsLine([claudeAt(50)], true).line).toBe("Claude has used 50% of its week.");
  });

  it("says when every account has room, and which is lowest", () => {
    expect(limitsLine([claudeAt(80), astraAt(40)])).toEqual({
      line: "All 2 accounts have room.",
      detail: "GPT 6.3 Astra is lowest, at 40% of its week.",
    });
  });

  it("says when every account is out, and which comes back first", () => {
    expect(limitsLine([claudeAt(0, 30 * HOUR), astraAt(0)])).toEqual({
      line: "Every account is out.",
      detail: "Claude is back first, in 1d 6h.",
    });
  });

  it("leads with the most left even when that one is low", () => {
    expect(limitsLine([claudeAt(18), astraAt(0)])).toEqual({
      line: "Claude has only 18% of its week left.",
      detail: "GPT 6.3 Astra is out.",
    });
  });

  it("has a plain sentence for every state without rows, and no numbers in any", () => {
    const empty = (reason: LimitsEmptyReason) =>
      limitsAnswer({ empty: reason }, { now, showUsed: false }).line;
    expect(empty("loading")).toBe("Reading your limits…");
    expect(empty("disconnected")).toBe("No machine is connected, so there are no limits to read.");
    expect(empty("needsAccess")).toBe("T3 Code needs your permission to read limits.");
    expect(empty("signedOut")).toBe("Sign in to an agent to see its limits here.");
    expect(empty("external")).toBe("These limits can only be read on the provider's site.");
    expect(empty("unreadable")).toBe("Your limits could not be read just now.");
    expect(empty("none")).toBe("None of your agents report limits.");
    expect(limitsLine([account("x", claude, "Claude", unsupported)]).line).toBe(
      "None of your agents report limits.",
    );
  });
});

function model(name: string, costUsd: number, totalTokens: number): ModelTotals {
  return {
    model: name,
    provider: "claude",
    costUsd,
    totalTokens,
    tokens: {
      uncachedInputTokens: 0,
      cachedInputTokens: 0,
      cacheCreationTokens: 0,
      outputTokens: totalTokens,
      reasoningTokens: 0,
    },
    records: 1,
    unpricedRecords: costUsd > 0 ? 0 : 1,
    unpricedTokens: costUsd > 0 ? 0 : totalTokens,
    costShare: 0,
    tokenShare: 0,
  };
}

function usage(models: readonly ModelTotals[], extra: Partial<MergedUsage> = {}): UsageDataState {
  const empty = mergeUsage([], USAGE_CONTRACT_VERSION);
  return {
    kind: "ready",
    merged: {
      ...empty,
      models,
      costUsd: models.reduce((sum, entry) => sum + entry.costUsd, 0),
      totalTokens: models.reduce((sum, entry) => sum + entry.totalTokens, 0),
      records: models.length,
      ...extra,
    },
  };
}

describe("usage page cost and token answers", () => {
  const options = { locale: "en-US" };
  const spend = usage(
    [
      model("Fable 5.2", 236.1, 1_020_000_000),
      model("GPT 6.3 Astra", 118.4, 612_000_000),
      model("Gemini 4", 41.9, 168_000_000),
      model("Opus 5.5", 16.4, 40_000_000),
    ],
    {
      cachedInputTokens: 1_674_400_000,
      costQuality: {
        providerReportedShare: 0,
        modelPricedShare: 1,
        unpricedShare: 0,
        cacheSavingsUsd: 1206,
      },
    },
  );

  it("answers cost with the total and what most of it was", () => {
    expect(costAnswer(spend, 30, options)).toEqual({
      line: "The last 30 days cost $412.80.",
      detail: "Fable 5.2 is over half of it.",
    });
    expect(costAnswer(usage([model("Fable 5.2", 3.2, 1000)]), 1, options)).toEqual({
      line: "The last 24 hours cost $3.20.",
      detail: "All of it was Fable 5.2.",
    });
  });

  it("answers tokens with the total, the main model and the cache", () => {
    expect(tokensAnswer(spend, 30, options)).toEqual({
      line: "1.84B tokens, mostly on Fable 5.2.",
      detail: "91% were cache reads. They saved $1,206.00.",
    });
  });

  it("never makes up a cost or zero fills one", () => {
    expect(costAnswer(usage([model("Local 1", 0, 2_000_000)]), 7, options)).toEqual({
      line: "The last 7 days used 2M tokens, and none of them has a price.",
      detail: "Set model prices to see what they cost.",
    });
    expect(costAnswer(usage([]), 30, options).line).toBe("Nothing ran in the last 30 days.");
    expect(tokensAnswer(usage([]), 90, options).line).toBe("No tokens in the last 90 days.");
    expect(costAnswer({ kind: "loading" }, 30, options).line).toBe("Adding up the last 30 days…");
    expect(tokensAnswer({ kind: "loading" }, 7, options).line).toBe(
      "Counting tokens for the last 7 days…",
    );
    expect(costAnswer({ kind: "disconnected" }, 30, options).line).toBe(
      "No machine is connected, so there is no usage to count.",
    );
    expect(tokensAnswer({ kind: "needsAccess" }, 30, options).line).toBe(
      "T3 Code needs your permission to read usage.",
    );
    expect(costAnswer({ kind: "unavailable", reason: "Sign in again." }, 30, options)).toEqual({
      line: "Usage is not available to this session.",
      detail: "Sign in again.",
    });
  });
});
