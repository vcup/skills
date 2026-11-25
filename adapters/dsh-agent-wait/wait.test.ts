import { describe, expect, test } from "bun:test";
import {
  AGENTS_DESCRIPTION,
  defaultTargets,
  isSatisfied,
  MAX_TIMER_DELAY_MS,
  MAX_TARGETS,
  MAX_NAME_LENGTH,
  MAX_RESULT_BYTES,
  narrowStopReason,
  normalizeArguments,
  projectResult,
  TOOL_DESCRIPTION,
  WaitArgumentError,
  WHOLE_TREE_HINT,
  wholeTreeHint,
  type MemberStatus,
} from "./wait.ts";

describe("normalizeArguments", () => {
  test("defaults are change + any + no timeout", () => {
    expect(normalizeArguments({})).toEqual({
      targetNames: undefined,
      event: "change",
      condition: "any",
      timeoutMs: undefined,
    });
  });

  test("accepts explicit values and an explicit timeout", () => {
    expect(
      normalizeArguments({ agents: ["a", "b"], event: "idle", condition: "all", timeout_ms: 50 }),
    ).toEqual({ targetNames: ["a", "b"], event: "idle", condition: "all", timeoutMs: 50 });
  });

  test("accepts null timeout as unbounded", () => {
    expect(normalizeArguments({ timeout_ms: null })).toMatchObject({ timeoutMs: undefined });
  });

  test("rejects unknown options instead of silently creating an infinite wait", () => {
    expect(() => normalizeArguments({ timeoutMs: 1 } as never)).toThrow(WaitArgumentError);
    expect(() => normalizeArguments({ event: null } as never)).toThrow(WaitArgumentError);
    for (const value of [null, [], false, "", 12]) {
      expect(() => normalizeArguments(value as never)).toThrow(WaitArgumentError);
    }
  });

  test("rejects duplicate target names", () => {
    expect(() => normalizeArguments({ agents: ["b", "a", "b"] })).toThrow(/duplicate agent name: "b"/);
  });

  test("rejects an empty agents array (omit to mean every member)", () => {
    expect(() => normalizeArguments({ agents: [] })).toThrow(WaitArgumentError);
    expect(() => normalizeArguments({ agents: [] })).toThrow(/non-empty/);
  });

  test("rejects a bad event, condition, and timeout with stable codes", () => {
    expect(() => normalizeArguments({ event: "both" as never })).toThrowError("event must be");
    expect(() => normalizeArguments({ condition: "none" as never })).toThrowError("condition must be");
    expect(() => normalizeArguments({ timeout_ms: 0 })).toThrow(/timeout_ms/);
    expect(() => normalizeArguments({ timeout_ms: MAX_TIMER_DELAY_MS + 1 })).toThrow(/timeout_ms/);
    expect(() => normalizeArguments({ timeout_ms: 1.5 })).toThrow(/timeout_ms/);
  });

  test("rejects NUL and whitespace-only names", () => {
    expect(() => normalizeArguments({ agents: ["ok", "a\0b"] })).toThrow(/non-empty name/);
    expect(() => normalizeArguments({ agents: ["   "] })).toThrow(/non-empty name/);
  });
});

describe("narrowStopReason", () => {
  test("passes known reasons through", () => {
    for (const reason of ["completed", "aborted", "error", "max-tokens", "refusal"] as const) {
      expect(narrowStopReason(reason)).toBe(reason);
    }
  });

  test("an unknown backend-added reason fails closed to error", () => {
    expect(narrowStopReason("future-variant")).toBe("error");
  });
});

describe("isSatisfied — latched change, not live status", () => {
  const targets = ["a", "b"];

  test("empty targets never satisfy", () => {
    expect(isSatisfied("any", "change", [], new Set(), new Map())).toBe(false);
    expect(isSatisfied("all", "change", [], new Set(), new Map())).toBe(false);
  });

  test("change + any satisfies on the first latched change", () => {
    expect(isSatisfied("any", "change", targets, new Set(["a"]), new Map())).toBe(true);
    expect(isSatisfied("any", "change", targets, new Set(), new Map())).toBe(false);
  });

  test("change + all requires every target to be latched", () => {
    expect(isSatisfied("all", "change", targets, new Set(["a"]), new Map())).toBe(false);
    expect(isSatisfied("all", "change", targets, new Set(["a", "b"]), new Map())).toBe(true);
  });

  test("a member that changed then reverted still counts for all", () => {
    // A is latched as changed; its *latest* status is back to the baseline value.
    // This must NOT erase A from the change set.
    const latest = new Map<string, MemberStatus>([["a", "inactive"], ["b", "inactive"]]);
    expect(isSatisfied("all", "change", targets, new Set(["a", "b"]), latest)).toBe(true);
  });

  test("idle + all is satisfied once every target's latest is inactive", () => {
    const latest = new Map<string, MemberStatus>([["a", "inactive"], ["b", "inactive"]]);
    expect(isSatisfied("all", "idle", targets, new Set(), latest)).toBe(true);
    const running = new Map<string, MemberStatus>([["a", "inactive"], ["b", "running"]]);
    expect(isSatisfied("all", "idle", targets, new Set(), running)).toBe(false);
  });

  test("idle ignores the change set entirely", () => {
    const latest = new Map<string, MemberStatus>([["a", "inactive"], ["b", "inactive"]]);
    expect(isSatisfied("any", "idle", targets, new Set(), latest)).toBe(true);
  });
});

describe("projectResult", () => {
  const args = { condition: "any", event: "change" } as const;
  const targets = ["b", "a"];
  const changed = new Set(["a"]); // a changed, even though its latest reverted
  const latest = new Map<string, MemberStatus>([
    ["a", "inactive"], // reverted to baseline
    ["b", "inactive"],
  ]);
  const stopReasons = new Map<string, "completed">([["a", "completed"]]);

  test("a satisfied wait reports latched changed, not baseline-vs-latest", () => {
    const result = projectResult(args, targets, changed, latest, stopReasons, false);
    expect(result.timedOut).toBe(false);
    expect(result.satisfiedBy).toEqual(["a"]);
    expect(result.changed).toEqual(["a"]); // a is still reported as changed
    expect(result.members).toEqual([
      { name: "a", status: "inactive", stopReason: "completed" },
      { name: "b", status: "inactive" },
    ]);
  });

  test("a timed-out wait reports empty satisfiedBy but keeps latched changed", () => {
    const result = projectResult(args, targets, changed, latest, stopReasons, true);
    expect(result.timedOut).toBe(true);
    expect(result.satisfiedBy).toEqual([]);
    expect(result.changed).toEqual(["a"]);
  });
});


test("target and rendered-result budgets fail explicitly instead of truncating", () => {
  expect(() => normalizeArguments({ agents: ["n".repeat(MAX_NAME_LENGTH + 1)] })).toThrow(/budget/);
  expect(() => normalizeArguments({ agents: Array.from({ length: MAX_TARGETS + 1 }, (_, i) => `n${i}`) })).toThrow(/at most/);
  expect(() => normalizeArguments({ agents: Array.from({ length: 100 }, (_, i) => `${i}${"x".repeat(1000)}`) })).toThrow(/budget/);
  const targets = Array.from({ length: MAX_TARGETS }, (_, i) => `n${i}`);
  expect(normalizeArguments({ agents: targets }).targetNames).toHaveLength(MAX_TARGETS);
  const latest = new Map(targets.map(name => [name, "inactive" as const]));
  const result = projectResult({ event: "idle", condition: "all" }, targets, new Set(), latest, new Map(), false);
  expect(result.members).toHaveLength(MAX_TARGETS);
  expect(new TextEncoder().encode(JSON.stringify(result)).byteLength).toBeLessThanOrEqual(MAX_RESULT_BYTES);
  expect(() => projectResult({ event: "idle", condition: "all" }, ["x".repeat(MAX_RESULT_BYTES)], new Set(), new Map(), new Map(), false)).toThrow(/output budget/);
});

describe("model-facing description — default call first, agents as narrowing", () => {
  test("the description advertises the no-argument default", () => {
    expect(TOOL_DESCRIPTION).toContain("by default");
    expect(TOOL_DESCRIPTION).toContain("call it with no arguments");
    expect(TOOL_DESCRIPTION).toContain("`event`, `condition`, or `timeout_ms`");
  });

  test("the description names narrowing as agents' purpose and its failure mode", () => {
    expect(TOOL_DESCRIPTION).toContain("narrowing filter");
    expect(TOOL_DESCRIPTION).toContain("unlisted member");
    expect(TOOL_DESCRIPTION).toContain("time out");
    // The selector-first phrasing is exactly what got the parameter filled in.
    expect(TOOL_DESCRIPTION).not.toContain("selected subagents");
    expect(TOOL_DESCRIPTION).not.toContain("subagents to wait on");
  });

  test("the description keeps the observe-never-deliver boundary", () => {
    expect(TOOL_DESCRIPTION).toContain("It observes, never delivers, messages");
  });

  test("the agents parameter reads as optional narrowing and keeps the accepted forms", () => {
    expect(AGENTS_DESCRIPTION).toContain("Optional narrowing filter");
    expect(AGENTS_DESCRIPTION).toContain("Omit it in the normal case");
    expect(AGENTS_DESCRIPTION).toContain("must not wake");
    expect(AGENTS_DESCRIPTION).toContain('path from the tree root, e.g. "reviewer/checker"');
    expect(AGENTS_DESCRIPTION).toContain("Session ids");
    expect(AGENTS_DESCRIPTION).toContain("The caller and the root (lead) are never valid targets");
    expect(AGENTS_DESCRIPTION).not.toContain("Omit to wait on every visible subagent.");
  });
});

describe("wholeTreeHint — equivalent selections are reported, real narrowing is silent", () => {
  const whole = ["alpha", "beta"];

  test("an explicit list equal to the whole tree is the omitted default, so it hints", () => {
    expect(wholeTreeHint(true, ["beta", "alpha"], whole)).toBe(WHOLE_TREE_HINT);
  });

  test("a genuinely narrowed list gets no hint", () => {
    expect(wholeTreeHint(true, ["alpha"], whole)).toBeUndefined();
  });

  test("a superset cannot be satisfied as equal and gets no hint", () => {
    expect(wholeTreeHint(true, ["alpha", "beta", "gamma"], whole)).toBeUndefined();
  });

  test("omitting agents is already the default, so it never hints", () => {
    expect(wholeTreeHint(false, whole, whole)).toBeUndefined();
  });
});

describe("projectResult — the hint annotates and never changes the outcome", () => {
  const args = { condition: "any", event: "change" } as const;
  const latest = new Map<string, MemberStatus>([["a", "inactive"]]);

  test("an omit-agents call and an all-members call are satisfied identically", () => {
    // Same status change, same targets: the default set and the explicit
    // whole-tree list must produce the same satisfaction outcome.
    const byDefault = projectResult(args, ["a"], new Set(["a"]), latest, new Map(), false);
    const narrowed = projectResult(args, ["a"], new Set(["a"]), latest, new Map(), false, undefined);
    expect(byDefault).toEqual(narrowed);
    expect(byDefault.satisfiedBy).toEqual(["a"]);
    expect("hint" in byDefault).toBe(false);
  });

  test("the hint is present when set and leaves every other field untouched", () => {
    const plain = projectResult(args, ["a"], new Set(["a"]), latest, new Map(), false);
    const hinted = projectResult(args, ["a"], new Set(["a"]), latest, new Map(), false, WHOLE_TREE_HINT);
    expect(hinted.hint).toBe(WHOLE_TREE_HINT);
    const { hint, ...rest } = hinted;
    expect(rest).toEqual(plain);
    expect(hint).toBe(WHOLE_TREE_HINT);
  });
});

describe("defaultTargets — the default is the whole tree minus root and caller", () => {
  test("every visible member except lead and the caller is the default target set", () => {
    expect(defaultTargets(["lead", "self", "alpha", "beta"], "self")).toEqual(["alpha", "beta"]);
  });

  test("naming exactly every visible member is the same selection the default yields", () => {
    const visible = ["lead", "self", "alpha", "beta"];
    const defaults = defaultTargets(visible, "self");
    // An explicit list of exactly those members, in any order, is the default.
    expect([...defaults].reverse()).toEqual(["beta", "alpha"]);
    expect(wholeTreeHint(true, ["beta", "alpha"], defaults)).toBe(WHOLE_TREE_HINT);
    // Narrowing to one member is not: the wait would ignore beta entirely.
    expect(wholeTreeHint(true, ["alpha"], defaults)).toBeUndefined();
  });

  test("a tree with only the root and the caller yields an empty default", () => {
    expect(defaultTargets(["lead", "self"], "self")).toEqual([]);
  });
});
