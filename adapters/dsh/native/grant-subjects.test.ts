/**
 * Grant-subject candidates, tested where the identity rules actually live.
 *
 * The question here is not "does the decoder accept a shape" (that is
 * `client/protocol.test.ts`) but **which Sessions a Host may name, and what root it may
 * state for each**. A session `ActorIdentity` is the pair `(sessionId, rootSessionId)`
 * and `sameActor` compares it by key, so a wrong root yields a grant that silently
 * authorizes nobody. Two mistakes are easy and both are covered here:
 *
 * 1. **Treating a fork as a subagent.** Walking `header.parentSession` to the top looks
 *    right and is wrong: a subagent child is created with `parentSession` +
 *    `origin:"subagent"` + `delegationDepth: parent+1`, while an ordinary fork is
 *    created with `isSeeded: true` and **none** of those. A fork is an independent
 *    top-level Session that merely shares history, so following its (possibly
 *    historical) `parentSession` would invent an ancestry.
 * 2. **Listing only resident Sessions.** The `grant` command does not check liveness
 *    and read authorization matches by identity key, so a persisted Session that is not
 *    loaded is a legitimate subject. Requiring a live Agent is a usability defect, not a
 *    domain constraint.
 *
 * The fixture drives the four facts the gatherer reads, through its structural runtime
 * interface — no DSH install is needed, which is the point of keeping the rules in a
 * plain module.
 *
 * @module adapters/dsh/native/grant-subjects.test
 */
import { describe, expect, test } from "bun:test";
import { grantSubjectCandidates, type GrantSubjectRuntime, type LiveRoot } from "./grant-subjects.ts";

const SIGNAL = new AbortController().signal;

/** One stand-in live agent. */
interface FixtureAgent { readonly id: string; readonly status?: "idle" | "running"; readonly session?: { readonly id: string; readonly title?: string } }

/** One Session the fixture Host knows: its header plus its own catalog children. */
interface FixtureSession {
  readonly parentSession?: string;
  readonly origin?: "subagent";
  readonly delegationDepth?: number;
  readonly title?: string;
  /**
   * Explicit catalog children. This is the *only* thing that proves a delegation edge.
   * A bare id means a local child (`continuable`); pass `{ id, mode }` to model an
   * `external` row, which names work the provider ran **without** a local child Session.
   */
  readonly children?: readonly (string | { readonly id: string; readonly mode: string })[];
}

/**
 * A fixture Host.
 *
 * `sessions` is what `observeSession` would return (header + `subagentCatalog`), and the
 * catalog is written out explicitly rather than derived from `parentSession`, because that
 * separation is precisely what the implementation under test must rely on: a child listed
 * in the catalog is a delegation child, and a Session with a `parentSession` but **absent**
 * from that catalog is a fork.
 */
function runtime(options: {
  readonly sessionIds: readonly string[];
  readonly sessions?: Readonly<Record<string, FixtureSession>>;
  readonly agents?: readonly FixtureAgent[];
  /**
   * Official live-root answers, keyed by agent id.
   *
   * - a string -> the accessor returned that root;
   * - `"no-owner"` -> it threw `UNAUTHORIZED` (a settled handle: `agents.get` still answers,
   *   but there is no active runtime owner);
   * - `"fault"` -> it threw something else (infrastructure failure).
   */
  readonly liveRoots?: Readonly<Record<string, string | "no-owner" | "fault">>;
  readonly throwOnWorkspaces?: boolean;
  readonly omitCatalog?: readonly string[];
  readonly unreadable?: readonly string[];
  readonly omitObserve?: boolean;
  readonly throwOnObserve?: readonly string[];
}): GrantSubjectRuntime {
  const agentById = new Map((options.agents ?? []).map(agent => [agent.id, agent]));
  return {
    workspaces: {
      list: () => {
        if (options.throwOnWorkspaces === true) throw new Error("registry unavailable");
        return [{ id: "ws-1", sessionIds: options.sessionIds }];
      },
    },
    agents: { get: id => agentById.get(id) },
    ...(options.omitObserve === true ? {} : {
      observe: async (sessionId: string) => {
        if (options.unreadable?.includes(sessionId) === true) return undefined;
        if (options.throwOnObserve?.includes(sessionId) === true) throw new Error("observe failed");
        const session = options.sessions?.[sessionId];
        if (session === undefined) return undefined;
        // A missing catalog projection means no proof is possible at all.
        if (options.omitCatalog?.includes(sessionId) === true) return undefined;
        return {
          header: { id: sessionId, ...session },
          children: (session.children ?? []).map(child => typeof child === "string" ? { id: child, mode: "continuable" } : child),
        };
      },
    }),
    // Present only when the fixture declares an official answer. A real `rootOf` always
    // returns a root for a live Agent, so an unlisted agent must mean "no official
    // reference available", not "official says undefined".
    ...(options.liveRoots === undefined ? {} : {
      rootOf: (agent: { readonly id: string }): LiveRoot => {
        const answer = options.liveRoots?.[agent.id];
        if (answer === "no-owner") {
          // The real accessor's shape: a SubagentError carrying `code === "UNAUTHORIZED"`.
          const error = new Error("agent has no active runtime owner") as Error & { code: string };
          error.code = "UNAUTHORIZED";
          throw error;
        }
        if (answer === "fault") throw new Error("cannot advance across missing seq");
        return answer === undefined ? { kind: "no-owner" } : { kind: "root", rootSessionId: answer };
      },
    }),
  };
}

describe("persisted Sessions are listable: residency is not authorization", () => {
  test("a registered Session with no live Agent is still a candidate", async () => {
    const { candidates, reason } = await grantSubjectCandidates(runtime({
      sessionIds: ["persisted-1"],
      sessions: { "persisted-1": {} },
    }), SIGNAL);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toEqual({ kind: "session", sessionId: "persisted-1", rootSessionId: "persisted-1", depth: 0 });
    expect(reason).toBeUndefined();
  });

  test("a non-resident candidate has no activity, because activity is a live fact", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["persisted-1"], sessions: { "persisted-1": {} },
    }), SIGNAL);
    expect(candidates[0]).not.toHaveProperty("activity");
  });

  test("a live Session keeps its real activity", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["live-1", "idle-1"],
      sessions: { "live-1": {}, "idle-1": {} },
      agents: [{ id: "live-1", status: "running" }, { id: "idle-1", status: "idle" }],
      // Both are depth-0 roots, so residency comes from their own rootOf answer.
      liveRoots: { "live-1": "live-1", "idle-1": "idle-1" },
    }), SIGNAL);
    expect(candidates.find(candidate => candidate.sessionId === "live-1")?.activity).toBe("running");
    expect(candidates.find(candidate => candidate.sessionId === "idle-1")?.activity).toBe("inactive");
  });

  test("live and persisted Sessions appear together", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["live-1", "persisted-1"],
      sessions: { "live-1": {}, "persisted-1": {} },
      agents: [{ id: "live-1" }],
    }), SIGNAL);
    expect(candidates.map(candidate => candidate.sessionId).sort()).toEqual(["live-1", "persisted-1"]);
  });
});

describe("root is proved through the parent's catalog, never walked through parentSession", () => {
  test("a fork is its own root even though parentSession names the source", async () => {
    // This is the case `parentSession`-walking gets wrong: the header names a source, but
    // the source's catalog does not list the fork, so there is no delegation edge.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["source-1", "fork-1"],
      sessions: {
        "source-1": { children: [] },
        // `parentSession` present, but NOT in source-1's catalog.
        "fork-1": { parentSession: "source-1" },
      },
    }), SIGNAL);
    const fork = candidates.find(candidate => candidate.sessionId === "fork-1");
    expect(fork?.rootSessionId).toBe("fork-1");
    expect(fork?.depth).toBe(0);
    // And the source itself is unaffected.
    expect(candidates.find(candidate => candidate.sessionId === "source-1")?.rootSessionId).toBe("source-1");
  });

  test("a subagent child resolves to its real ancestor root", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "child-1"],
      sessions: {
        "root-1": { children: ["child-1"] },
        "child-1": { parentSession: "root-1" },
      },
    }), SIGNAL);
    const child = candidates.find(candidate => candidate.sessionId === "child-1");
    expect(child?.rootSessionId).toBe("root-1");
    expect(child?.rootSessionId).not.toBe(child?.sessionId);
    expect(child?.depth).toBe(1);
  });

  test("a multi-level chain resolves to the top, not the immediate parent", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "mid-1", "leaf-1"],
      sessions: {
        "root-1": { children: ["mid-1"] },
        "mid-1": { parentSession: "root-1", children: ["leaf-1"] },
        "leaf-1": { parentSession: "mid-1" },
      },
    }), SIGNAL);
    expect(candidates.find(candidate => candidate.sessionId === "leaf-1")?.rootSessionId).toBe("root-1");
    expect(candidates.find(candidate => candidate.sessionId === "leaf-1")?.depth).toBe(2);
    expect(candidates.find(candidate => candidate.sessionId === "mid-1")?.rootSessionId).toBe("root-1");
  });

  test("a fork of a subagent child is still its own root", async () => {
    // A fork of a child is a fresh top-level Session, so it must not inherit the child's root.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "child-1", "fork-of-child-1"],
      sessions: {
        "root-1": { children: ["child-1"] },
        // The child's catalog does NOT contain the fork.
        "child-1": { parentSession: "root-1", children: [] },
        "fork-of-child-1": { parentSession: "child-1" },
      },
    }), SIGNAL);
    expect(candidates.find(candidate => candidate.sessionId === "fork-of-child-1")?.rootSessionId).toBe("fork-of-child-1");
    expect(candidates.find(candidate => candidate.sessionId === "child-1")?.rootSessionId).toBe("root-1");
  });

  test("the catalog decides, not origin or delegationDepth", async () => {
    // Two Sessions with the SAME ancestry fields, differing only in catalog membership.
    // Depth/origin are deliberately identical so the test proves they are not consulted.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "listed-1", "unlisted-1"],
      sessions: {
        "root-1": { children: ["listed-1"] },
        "listed-1": { parentSession: "root-1", origin: "subagent", delegationDepth: 1 },
        "unlisted-1": { parentSession: "root-1", origin: "subagent", delegationDepth: 1 },
      },
    }), SIGNAL);
    expect(candidates.find(candidate => candidate.sessionId === "listed-1")?.rootSessionId).toBe("root-1");
    // Same header claims, but absent from the catalog: therefore its own root.
    expect(candidates.find(candidate => candidate.sessionId === "unlisted-1")?.rootSessionId).toBe("unlisted-1");
  });

  test("an `external` catalog row leaves the root unprovable, so the candidate is dropped", async () => {
    // The provider ran that work without a local child Session, so a row naming it must not
    // send the walk to a parent it does not actually belong to.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "worker-1"],
      sessions: {
        "root-1": { children: [{ id: "worker-1", mode: "external" }] },
        "worker-1": { parentSession: "root-1" },
      },
    }), SIGNAL);
    // The row proves neither "local child" nor "top-level": the header still points at the
    // parent. Both answers would be a guess, and a persisted candidate has no live `rootOf`
    // to catch a wrong one, so it is withheld.
    expect(candidates.map(candidate => candidate.sessionId)).not.toContain("worker-1");
    // The parent itself is unaffected: it is still resolvable as its own root.
    expect(candidates.find(candidate => candidate.sessionId === "root-1")?.rootSessionId).toBe("root-1");
  });

  test("an empty catalog is a proven absence, distinct from a missing projection", async () => {
    // Empty catalog = this Session recorded no children, so the child really is top-level.
    const empty = await grantSubjectCandidates(runtime({
      sessionIds: ["child-1"],
      sessions: { "child-1": { parentSession: "root-1" }, "root-1": { children: [] } },
    }), SIGNAL);
    // Missing projection = no evidence at all, so the candidate is withheld instead.
    const missing = await grantSubjectCandidates(runtime({
      sessionIds: ["child-1"],
      sessions: { "child-1": { parentSession: "root-1" }, "root-1": {} },
      omitCatalog: ["root-1"],
    }), SIGNAL);
    expect(empty.candidates.map(candidate => candidate.sessionId)).toEqual(["child-1"]);
    expect(missing.candidates).toEqual([]);
  });

  test("a legacy child with depth but no origin still resolves through the catalog", async () => {
    // Released v0/v1 headers must carry delegationDepth and may omit origin entirely, so a
    // rule keyed on `origin` would drop this legitimate child.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "legacy-child-1"],
      sessions: {
        "root-1": { children: ["legacy-child-1"] },
        "legacy-child-1": { parentSession: "root-1", delegationDepth: 1 },
      },
    }), SIGNAL);
    expect(candidates.find(candidate => candidate.sessionId === "legacy-child-1")?.rootSessionId).toBe("root-1");
  });
});

describe("a root that cannot be proved is dropped, never guessed", () => {
  test("an unreadable parent drops the child", async () => {
    // Not evidence of a fork: we simply cannot tell, so we withhold rather than self-root.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["child-1"],
      sessions: { "child-1": { parentSession: "gone-1" } },
      unreadable: ["gone-1"],
    }), SIGNAL);
    expect(candidates.map(candidate => candidate.sessionId)).not.toContain("child-1");
  });

  test("a parent with no catalog projection drops the child", async () => {
    // Without `subagentCatalog` the delegation edge cannot be proved either way.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["child-1"],
      sessions: { "child-1": { parentSession: "root-1" }, "root-1": {} },
      omitCatalog: ["root-1"],
    }), SIGNAL);
    expect(candidates).toEqual([]);
  });

  test("a parent outside the visible Workspace set is still readable as evidence", async () => {
    // The candidate's own accounting is what makes it offerable; its parent only has to be
    // *readable*, not offered. Excluding it here would hide a legitimate child.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["child-1"],
      sessions: {
        // `root-1` is NOT in sessionIds, but its catalog proves the edge.
        "root-1": { children: ["child-1"] },
        "child-1": { parentSession: "root-1" },
      },
    }), SIGNAL);
    expect(candidates.map(candidate => candidate.sessionId)).toEqual(["child-1"]);
    expect(candidates[0]?.rootSessionId).toBe("root-1");
    // The ancestor is never offered as a candidate itself.
    expect(candidates.map(candidate => candidate.sessionId)).not.toContain("root-1");
  });

  test("a cycle is dropped, not looped", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["a", "b"],
      sessions: {
        a: { parentSession: "b" },
        b: { parentSession: "a", children: ["a"] },
      },
    }), SIGNAL);
    // `b`'s catalog lists `a`, so `a`'s parent is `b`; then `b`'s parent is `a` → cycle.
    expect(candidates.map(candidate => candidate.sessionId)).not.toContain("a");
  });

  test("a disagreement between the catalog walk and the official live rootOf drops the candidate", async () => {
    // Two official services describing different trees: withhold rather than pick a winner.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "child-1"],
      sessions: {
        "root-1": { children: ["child-1"] },
        "child-1": { parentSession: "root-1" },
      },
      agents: [{ id: "child-1" }],
      liveRoots: { "child-1": "some-other-root" },
    }), SIGNAL);
    expect(candidates.map(candidate => candidate.sessionId)).not.toContain("child-1");
  });

  test("agreement between the catalog walk and rootOf keeps the candidate", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "child-1"],
      sessions: {
        "root-1": { children: ["child-1"] },
        "child-1": { parentSession: "root-1" },
      },
      agents: [{ id: "child-1" }],
      liveRoots: { "child-1": "root-1" },
    }), SIGNAL);
    expect(candidates.find(candidate => candidate.sessionId === "child-1")?.rootSessionId).toBe("root-1");
  });

  test("a settled child keeps its catalog root: a stale registry handle must not drop it", async () => {
    // The measured failure this fixes. After `await activation.result` + `dispose()` the Agent
    // is still in the registry, so `agents.get` answers — but it has no active runtime owner,
    // and `listDescendants` reports it `inactive`. Treating the throw as a conflict silently
    // removed every settled subagent from the candidate list.
    const { candidates, reason } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "child-1"],
      sessions: { "root-1": { children: ["child-1"] }, "child-1": { parentSession: "root-1" } },
      agents: [{ id: "child-1", status: "idle" }],
      liveRoots: { "child-1": "no-owner" },
    }), SIGNAL);
    const child = candidates.find(candidate => candidate.sessionId === "child-1");
    expect(child?.rootSessionId).toBe("root-1");
    expect(child?.depth).toBe(1);
    // A settled Session is not "inactive-but-loaded", so activity must be absent.
    expect(child).not.toHaveProperty("activity");
    expect(reason).toBeUndefined();
  });

  test("a stale handle whose rootOf throws is not a conflict", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "child-1"],
      sessions: { "root-1": { children: ["child-1"] }, "child-1": { parentSession: "root-1" } },
      agents: [{ id: "child-1" }],
      liveRoots: { "child-1": "no-owner" },
    }), SIGNAL);
    expect(candidates.find(candidate => candidate.sessionId === "child-1")?.rootSessionId).toBe("root-1");
  });

  test("a truly resident child with a disagreeing rootOf IS dropped", async () => {
    // The other side of the line: the accessor returned a root, so a disagreement is real.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "child-1"],
      sessions: { "root-1": { children: ["child-1"] }, "child-1": { parentSession: "root-1" } },
      agents: [{ id: "child-1" }],
      liveRoots: { "child-1": "different-root" },
    }), SIGNAL);
    expect(candidates.map(candidate => candidate.sessionId)).not.toContain("child-1");
  });

  test("an unexpected fault in the live accessor withholds rather than silently succeeding", async () => {
    // A corrupt projection is an infrastructure failure, not a lifecycle fact: it must not be
    // read as "this Session is merely settled" and must not produce a candidate either.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "child-1"],
      sessions: { "root-1": { children: ["child-1"] }, "child-1": { parentSession: "root-1" } },
      agents: [{ id: "child-1" }],
      liveRoots: { "child-1": "fault" },
    }), SIGNAL);
    // The faulting Session is withheld, while the healthy root is still offered: the fault is
    // contained to one candidate rather than blanking the picker.
    expect(candidates.map(candidate => candidate.sessionId)).not.toContain("child-1");
    expect(candidates.map(candidate => candidate.sessionId)).toContain("root-1");

    // With nothing left, the empty list carries a reason rather than a silent [].
    const all = await grantSubjectCandidates(runtime({
      sessionIds: ["child-1"], sessions: { "child-1": {} },
      agents: [{ id: "child-1" }], liveRoots: { "child-1": "fault" },
    }), SIGNAL);
    expect(all.candidates).toEqual([]);
    expect(all.reason).toEqual(expect.any(String));
  });

  test("an idle-resident Session is still a live reference answer", async () => {
    // `status: "idle"` means "not inside a turn", not "not resident": the accessor answers,
    // so the cross-check applies and `activity` is reported as inactive.
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "child-1"],
      sessions: { "root-1": { children: ["child-1"] }, "child-1": { parentSession: "root-1" } },
      agents: [{ id: "child-1", status: "idle" }],
      liveRoots: { "child-1": "root-1" },
    }), SIGNAL);
    const child = candidates.find(candidate => candidate.sessionId === "child-1");
    expect(child?.rootSessionId).toBe("root-1");
    expect(child?.activity).toBe("inactive");
  });

  test("an observe failure on one Session does not fail the list", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["boom-1", "good-1"],
      sessions: { "boom-1": {}, "good-1": {} },
      throwOnObserve: ["boom-1"],
    }), SIGNAL);
    expect(candidates.map(candidate => candidate.sessionId)).toEqual(["good-1"]);
  });
});

describe("the visible set is the Host's Workspace accounting", () => {
  test("a Session outside every registered Workspace is not offered", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1"],
      sessions: { "root-1": {}, "stray-1": {} },
    }), SIGNAL);
    expect(candidates.map(candidate => candidate.sessionId)).toEqual(["root-1"]);
  });

  test("duplicate accounting across Workspaces yields one candidate", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["root-1", "root-1"], sessions: { "root-1": {} },
    }), SIGNAL);
    expect(candidates).toHaveLength(1);
  });

  test("order is stable and independent of enumeration order", async () => {
    const sessions = { "root-1": {}, "a-1": {}, "b-1": {} };
    const first = await grantSubjectCandidates(runtime({ sessionIds: ["root-1", "b-1", "a-1"], sessions }), SIGNAL);
    const second = await grantSubjectCandidates(runtime({ sessionIds: ["a-1", "root-1", "b-1"], sessions }), SIGNAL);
    expect(first.candidates).toEqual(second.candidates);
  });

  test("a Session with no name stays nameless, and two same-name Sessions differ by id", async () => {
    const { candidates } = await grantSubjectCandidates(runtime({
      sessionIds: ["x-1", "y-1", "bare-1"],
      sessions: { "x-1": {}, "y-1": {}, "bare-1": {} },
      agents: [
        { id: "x-1", session: { id: "x-1", title: "reviewer" } },
        { id: "y-1", session: { id: "y-1", title: "reviewer" } },
        { id: "bare-1" },
      ],
    }), SIGNAL);
    expect(candidates.find(candidate => candidate.sessionId === "bare-1")).not.toHaveProperty("name");
    const ids = candidates.map(candidate => candidate.sessionId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(candidates.filter(candidate => candidate.name === "reviewer")).toHaveLength(2);
  });
});

describe("absence is explained, never an unexplained empty list", () => {
  test("no registry", async () => {
    const result = await grantSubjectCandidates({}, SIGNAL);
    expect(result.candidates).toEqual([]);
    expect(result.reason).toEqual(expect.any(String));
  });

  test("registry read failure", async () => {
    const result = await grantSubjectCandidates(runtime({ sessionIds: [], throwOnWorkspaces: true }), SIGNAL);
    expect(result.reason).toContain("Workspace registry");
  });

  test("no Session registered", async () => {
    const result = await grantSubjectCandidates(runtime({ sessionIds: [] }), SIGNAL);
    expect(result.reason).toContain("Session");
  });

  test("no observe capability", async () => {
    const result = await grantSubjectCandidates(runtime({ sessionIds: ["x"], omitObserve: true }), SIGNAL);
    expect(result.candidates).toEqual([]);
    expect(result.reason).toEqual(expect.any(String));
  });
});
