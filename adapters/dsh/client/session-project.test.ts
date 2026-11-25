/**
 * The six verdicts, table-driven, plus the joins the resolver must refuse.
 *
 * The catalogue rows here are the **decoded** shape `decodeProjects` really produces:
 * `{ project_id, …, binding_id?, binding?: descriptor | null, binding_state?: "active" | "none" | "multiple" }`.
 * Three shapes that look similar and mean different things, and the tests keep them apart:
 *
 * - `binding: null` **is a statement** ("no single active binding"), so the derivation may
 *   conclude `unbound`;
 * - `binding` **absent** is ignorance (a Host older than the field), so it may not;
 * - `binding: null` with `binding_state: "multiple"` is a project the wire cannot attribute to a
 *   Workspace, so it must stop this Client from confidently naming a *different* project.
 *
 * Four tests exist specifically to catch a plausible wrong implementation:
 * - the address-mismatch test: two rows with the *same* `native_workspace_ref` but different
 *   `canonical_address` values must read as one match, because the ref is the identity and the
 *   Host resolves on `nativeWorkspaceRef` + `worldIdentity`, not on a path;
 * - the path-equality test: a matching `canonical_address` with a different ref is not a match;
 * - the no-descriptor test: a `binding_id`-only catalogue answers `unsupported`, not `unbound`,
 *   because "nothing is bound" is a claim the Client cannot make;
 * - the multiple-bindings test: a second project whose own bindings are ambiguous must not be
 *   dismissed, so the clean project cannot be shown with confidence.
 *
 * @module adapters/dsh/client/session-project.test
 */
import { describe, expect, test } from "bun:test";
import { resolveSessionProject, retainChoice, workspaceOfSession, workspaceSnapshot, type SessionProject } from "./session-project.ts";

const workspace = (workspaceId: string, sessionIds: readonly string[], path = `/host/${workspaceId}`) => ({ workspaceId, path, title: workspaceId, sessionIds });
/** A decoded descriptor: the exact three keys, `active` the literal true. */
const descriptor = (native_workspace_ref: string, canonical_address = `/host/${native_workspace_ref}`) => ({ native_workspace_ref, canonical_address, active: true as const });
/** A catalogue row bound to a Workspace, as the descriptor-era Host sends it. */
const boundRow = (project_id: string, native_workspace_ref: string | undefined, overrides: Record<string, unknown> = {}) =>
  ({ project_id, binding_id: `binding-${project_id}`, binding_state: "active", ...(native_workspace_ref === undefined ? {} : { binding: descriptor(native_workspace_ref) }), ...overrides });
/** A row that states it has no single active binding. */
const unboundRow = (project_id: string, overrides: Record<string, unknown> = {}) =>
  ({ project_id, binding: null, binding_state: "none", ...overrides });
/** A row that states it has several active bindings, and therefore cannot be attributed here. */
const severalRow = (project_id: string, overrides: Record<string, unknown> = {}) =>
  ({ project_id, binding_id: `binding-${project_id}`, binding: null, binding_state: "multiple", ...overrides });
/** A row from a Host that predates the descriptor field entirely. */
const silentRow = (project_id: string) => ({ project_id, binding_id: `binding-${project_id}` });

/** One table row: the inputs, and the exact verdict expected. */
interface Case {
  readonly name: string;
  readonly sessionId?: string;
  readonly items: readonly unknown[];
  /** `undefined` means the Host sent no `projects` list at all — not the same as an empty one. */
  readonly projects?: readonly unknown[];
  readonly chosen?: string;
  readonly expected: SessionProject;
}

const cases: readonly Case[] = [
  {
    name: "no-session: a session-maybe occurrence has no identity to resolve",
    sessionId: undefined,
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1")],
    expected: { kind: "no-session" },
  },
  {
    name: "no-session: an empty id is not a session",
    sessionId: "",
    items: [workspace("ws-1", [""])],
    projects: [boundRow("p", "ws-1")],
    expected: { kind: "no-session" },
  },
  {
    name: "no-workspace: the session is in no registry row",
    sessionId: "s-blank",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1")],
    expected: { kind: "no-workspace" },
  },
  {
    name: "no-workspace: no registry rows at all",
    sessionId: "s-1",
    items: [],
    projects: [boundRow("p", "ws-1")],
    expected: { kind: "no-workspace" },
  },
  {
    name: "no-workspace: a row with no usable sessionIds does not account for it",
    sessionId: "s-1",
    items: [{ workspaceId: "ws-1", path: "/host/ws-1" }, null, "row", 7],
    projects: [boundRow("p", "ws-1")],
    expected: { kind: "no-workspace" },
  },
  {
    name: "unbound: rows carry descriptors but none names this workspace",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-2"), boundRow("q", "ws-3")],
    expected: { kind: "unbound" },
  },
  {
    name: "unbound: an empty catalogue names nothing",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [],
    expected: { kind: "unbound" },
  },
  {
    name: "unbound: the reviewer's single unbound project (binding null, state none) is a statement",
    // The exact fixture from probe-adversarial/single-unbound.ts, in its decoded form. It used to
    // answer `unsupported` because no row carried a descriptor at all.
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p-only", binding: null, binding_state: "none" }],
    expected: { kind: "unbound" },
  },
  {
    name: "unbound: binding null without the discriminator is read as none, not as several",
    // A Host that states "no single binding" before it also states which of the two cases it is.
    // Nothing can hide behind that: the statement itself rules out an attributabble candidate.
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1"), { project_id: "q", binding: null }],
    expected: { kind: "bound", projectId: "p" },
  },
  {
    name: "bound: exactly one row's nested descriptor names the workspace",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1", "s-2"])],
    projects: [boundRow("p", "ws-1"), boundRow("q", "ws-2")],
    expected: { kind: "bound", projectId: "p" },
  },
  {
    name: "bound: the descriptor's own address is carried through, unmatched keys ignored",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", title: "P", read_revision: "a".repeat(40), capabilities: [], binding: descriptor("ws-1", "/host/ws-1") }],
    expected: { kind: "bound", projectId: "p" },
  },
  {
    name: "ambiguous: two rows' nested descriptors name the same workspace",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1"), boundRow("q", "ws-1")],
    expected: { kind: "ambiguous", projectIds: ["p", "q"] },
  },
  {
    name: "ambiguous: two projects bound to the same workspace, reversed order, is still ambiguous",
    // The reviewer asked for this direction explicitly: several projects on one Workspace is the
    // one case a picker is legitimate, and order must not change it.
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("q", "ws-1"), boundRow("p", "ws-1"), unboundRow("r")],
    expected: { kind: "ambiguous", projectIds: ["q", "p"] },
  },
  {
    name: "unsupported: rows carry only binding_id (a descriptor-less Host)",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [silentRow("p"), silentRow("q")],
    expected: { kind: "unsupported", reason: "host-cannot-say" },
  },
  {
    name: "unsupported: rows carry no descriptor and no binding_id at all",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p" }, { project_id: "q" }],
    expected: { kind: "unsupported", reason: "host-cannot-say" },
  },
  {
    name: "unsupported: no catalogue was read, which is not a statement about the project",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: undefined,
    expected: { kind: "unsupported", reason: "no-catalogue" },
  },
  {
    name: "unsupported: a project with several active bindings may be this workspace's",
    // The reviewer's exact two-active-binding scenario, decoded. `p-a` is cleanly bound to ws-1
    // and `p-b` has two bindings, one of them naming ws-1. The Host answers `binding_ambiguous`;
    // a client that showed `p-a` would confidently display a project the archive refuses, so
    // the honest verdict is "cannot attribute", never `bound`.
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p-a", "ws-1"), { project_id: "p-b", binding_id: "binding-p-b", binding: null, binding_state: "multiple" }],
    expected: { kind: "unsupported", reason: "unattributable-candidate" },
  },
  {
    name: "unsupported: an ambiguous candidate blocks a clean match even beside an unbound row",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [severalRow("p-b"), unboundRow("p-c"), boundRow("p-a", "ws-1")],
    expected: { kind: "unsupported", reason: "unattributable-candidate" },
  },
  {
    name: "ambiguous: two definite matches stay a picker even beside an unshadowed candidate",
    // With two rows that definitely name this workspace, the answer is `ambiguous` either way
    // (the Host refuses for the same reason), so the picker remains the honest recovery.
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1"), boundRow("q", "ws-1"), severalRow("r")],
    expected: { kind: "ambiguous", projectIds: ["p", "q"] },
  },
  {
    name: "bound: a stated-multiple project that definitely cannot be this workspace still blocks",
    // Deliberate asymmetry, and it is the conservative direction: the wire does not say *which*
    // workspaces a several-binding project names, so this Client cannot prove it is unrelated.
    // The cost is a refusal on a Host-side ambiguity; the alternative is showing a project the
    // Host would refuse with `binding_ambiguous`.
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1"), severalRow("q")],
    expected: { kind: "unsupported", reason: "unattributable-candidate" },
  },
  {
    name: "unbound: a stated-multiple project alone cannot prove this workspace is unbound",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [severalRow("q")],
    expected: { kind: "unsupported", reason: "unattributable-candidate" },
  },
  {
    name: "unreadable: a descriptor that names no workspace fails closed",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", binding: { native_workspace_ref: "", canonical_address: "/host/ws-1", active: true } }],
    expected: { kind: "unsupported", reason: "unreadable" },
  },
  {
    name: "unreadable: a descriptor that is not an object at all fails closed",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", binding: "ws-1" }],
    expected: { kind: "unsupported", reason: "unreadable" },
  },
  {
    name: "unreadable: an unknown binding state is refused, never ignored",
    // A fourth state would change whether an unattributable candidate exists, which is exactly
    // the difference between `unbound` and `unsupported`.
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", binding: null, binding_state: "perhaps" }],
    expected: { kind: "unsupported", reason: "unreadable" },
  },
  {
    name: "unreadable: binding_state without binding is a shape no Host emits",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", binding_state: "none" }],
    expected: { kind: "unsupported", reason: "unreadable" },
  },
  {
    name: "unreadable: a descriptor contradicted by its state is refused",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", binding: descriptor("ws-1"), binding_state: "multiple" }],
    expected: { kind: "unsupported", reason: "unreadable" },
  },
  {
    name: "unreadable: active false in a hand-built descriptor is refused, not read as unbound",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", binding: { ...descriptor("ws-1"), active: false } }],
    expected: { kind: "unsupported", reason: "unreadable" },
  },
  {
    name: "unsupported: the workspace row has no usable identity",
    sessionId: "s-1",
    items: [{ path: "/host/ws-1", sessionIds: ["s-1"] }],
    projects: [boundRow("p", "ws-1")],
    expected: { kind: "unsupported", reason: "unreadable" },
  },
  {
    name: "unsupported: a matching row with no project id cannot be named",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("", "ws-1")],
    expected: { kind: "unsupported", reason: "unreadable" },
  },
  {
    name: "bound: the user's answer to an ambiguity selects exactly that project",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1"), boundRow("q", "ws-1")],
    chosen: "q",
    expected: { kind: "bound", projectId: "q" },
  },
  {
    name: "ambiguous: a choice that was never a candidate is ignored",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1"), boundRow("q", "ws-1")],
    chosen: "not-a-project",
    expected: { kind: "ambiguous", projectIds: ["p", "q"] },
  },
  {
    name: "bound: a choice cannot override a definite derivation",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1"), boundRow("q", "ws-2")],
    chosen: "q",
    expected: { kind: "bound", projectId: "p" },
  },
  {
    name: "unbound: a choice cannot manufacture a bound project",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-2")],
    chosen: "p",
    expected: { kind: "unbound" },
  },
  {
    name: "unsupported: a choice does not resolve an unattributable catalogue",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [boundRow("p", "ws-1"), severalRow("q")],
    chosen: "p",
    expected: { kind: "unsupported", reason: "unattributable-candidate" },
  },
];

describe("Session project resolution", () => {
  for (const item of cases) {
    test(item.name, () => {
      const actual = resolveSessionProject({ sessionId: item.sessionId, workspaces: { items: item.items }, catalogue: { projects: item.projects }, chosen: item.chosen });
      expect(actual).toEqual(item.expected);
    });
  }

  test("two sessions in different workspaces resolve to their own projects", () => {
    const workspaces = { items: [workspace("ws-1", ["s-1"]), workspace("ws-2", ["s-2"])] };
    const catalogue = { projects: [boundRow("p", "ws-1"), boundRow("q", "ws-2")] };
    expect(resolveSessionProject({ sessionId: "s-1", workspaces, catalogue })).toEqual({ kind: "bound", projectId: "p" });
    expect(resolveSessionProject({ sessionId: "s-2", workspaces, catalogue })).toEqual({ kind: "bound", projectId: "q" });
    // The same two sessions, seen with the registry rows reversed, do not swap projects.
    expect(resolveSessionProject({ sessionId: "s-1", workspaces: { items: [...workspaces.items].reverse() }, catalogue })).toEqual({ kind: "bound", projectId: "p" });
  });

  test("a workspace row that lists a root session id resolves for that root", () => {
    // The Host accounts root sessions; a row listing both a root and a child must resolve each
    // listed id to the row's own project rather than to the child's parent.
    const workspaces = { items: [workspace("ws-1", ["root-1", "child-1"])] };
    const catalogue = { projects: [boundRow("p", "ws-1")] };
    expect(resolveSessionProject({ sessionId: "root-1", workspaces, catalogue })).toEqual({ kind: "bound", projectId: "p" });
    expect(resolveSessionProject({ sessionId: "child-1", workspaces, catalogue })).toEqual({ kind: "bound", projectId: "p" });
    expect(resolveSessionProject({ sessionId: "grandchild-1", workspaces, catalogue })).toEqual({ kind: "no-workspace" });
  });

  test("one binding_id-only row among described ones does not make the catalogue unsupported", () => {
    // The key is "does *any* row carry a descriptor": one row from a pre-descriptor archive is
    // simply not joinable, and the described row still answers the question.
    const workspaces = { items: [workspace("ws-1", ["s-1"])] };
    const catalogue = { projects: [silentRow("legacy"), boundRow("p", "ws-1")] };
    expect(resolveSessionProject({ sessionId: "s-1", workspaces, catalogue })).toEqual({ kind: "bound", projectId: "p" });
  });

  test("identity is the native workspace ref, not the canonical address", () => {
    // Same ref, two different addresses: the Host resolves a binding on
    // `nativeWorkspaceRef` + `worldIdentity` (`Store.resolve`), and `canonicalAddress` is a
    // second fact about that same binding — a stale or differently-spelled address must not
    // turn a real project into an "unbound workspace", nor one project into two.
    const workspaces = { items: [workspace("ws-1", ["s-1"])] };
    const catalogue = {
      projects: [
        { project_id: "p", binding: descriptor("ws-1", "/host/ws-1") },
        { project_id: "q", binding: descriptor("ws-1", "/host/somewhere-else") },
      ],
    };
    // Two rows still name two projects — the *ref* is what matches, so this is ambiguous, not
    // "one match chosen by address".
    expect(resolveSessionProject({ sessionId: "s-1", workspaces, catalogue })).toEqual({ kind: "ambiguous", projectIds: ["p", "q"] });

    // And one row alone with a mismatched address is still that workspace's project.
    const single = { projects: [{ project_id: "p", binding: descriptor("ws-1", "/host/a-stale-spelling") }] };
    expect(resolveSessionProject({ sessionId: "s-1", workspaces, catalogue: single })).toEqual({ kind: "bound", projectId: "p" });
  });

  test("a matching canonical address with a different ref is not a match", () => {
    const workspaces = { items: [workspace("ws-1", ["s-1"], "/host/shared")] };
    const catalogue = { projects: [{ project_id: "p", binding: descriptor("ws-2", "/host/shared") }] };
    expect(resolveSessionProject({ sessionId: "s-1", workspaces, catalogue })).toEqual({ kind: "unbound" });
  });

  test("a duplicate descriptor for the same project is one match, not ambiguity", () => {
    const workspaces = { items: [workspace("ws-1", ["s-1"])] };
    const catalogue = { projects: [boundRow("p", "ws-1"), boundRow("p", "ws-1")] };
    expect(resolveSessionProject({ sessionId: "s-1", workspaces, catalogue })).toEqual({ kind: "bound", projectId: "p" });
  });

  test("a malformed snapshot is empty, not a crash", () => {
    expect(resolveSessionProject({ sessionId: "s-1", workspaces: {}, catalogue: {} })).toEqual({ kind: "no-workspace" });
    expect(resolveSessionProject({ sessionId: "s-1", workspaces: { items: [] }, catalogue: { projects: [boundRow("p", "ws-1")] } })).toEqual({ kind: "no-workspace" });
  });

  test("workspaceOfSession reads registry membership and nothing else", () => {
    const snapshot = { items: [workspace("ws-1", ["s-1"], "/host/one"), workspace("ws-2", ["s-2"], "/host/two")] };
    expect(workspaceOfSession("s-2", snapshot)?.workspaceId).toBe("ws-2");
    expect(workspaceOfSession("s-3", snapshot)).toBeUndefined();
    expect(workspaceOfSession(undefined, snapshot)).toBeUndefined();
    expect(workspaceOfSession("s-1", {})).toBeUndefined();
  });

  test("workspaceSnapshot reads the registry service, and is empty when it is absent", () => {
    const registry = { list: { getSnapshot: () => ({ items: [workspace("ws-1", ["s-1"])] }) } };
    expect(workspaceSnapshot(registry).items).toHaveLength(1);
    expect(workspaceSnapshot(undefined)).toEqual({ items: [] });
    expect(workspaceSnapshot({})).toEqual({ items: [] });
    expect(workspaceSnapshot({ list: { getSnapshot: () => ({ items: undefined }) } })).toEqual({ items: [] });
    expect(resolveSessionProject({ sessionId: "s-1", workspaces: workspaceSnapshot(registry), catalogue: { projects: [boundRow("p", "ws-1")] } }))
      .toEqual({ kind: "bound", projectId: "p" });
  });
});

/**
 * The shell's invalidation rule, tested where it is defined.
 *
 * The resolver already ignores a stale `chosen`; `retainChoice` is the *state* rule on top of it
 * — which answers "may this remembered answer still be remembered" for the one render phase
 * where a component holds it. It is written once, here, precisely so the shell cannot grow a
 * second, subtly different copy.
 */
describe("retaining a user's choice", () => {
  test("keeps an id that is still one of the ambiguous candidates", () => {
    expect(retainChoice({ kind: "ambiguous", projectIds: ["p", "q"] }, "q")).toBe("q");
  });

  test("drops an id the ambiguity no longer names", () => {
    // The catalogue moved: a rebind removed `q`, so the answer cannot survive it.
    expect(retainChoice({ kind: "ambiguous", projectIds: ["p"] }, "q")).toBeUndefined();
  });

  test("drops the answer as soon as the derivation is no longer ambiguous", () => {
    // Including `bound`: once the Host names one project there is nothing left to choose, and
    // keeping the old answer would silently override a later, different ambiguity.
    expect(retainChoice({ kind: "bound", projectId: "q" }, "q")).toBeUndefined();
    expect(retainChoice({ kind: "unbound" }, "q")).toBeUndefined();
    expect(retainChoice({ kind: "unsupported", reason: "no-catalogue" }, "q")).toBeUndefined();
  });

  test("an absent answer stays absent", () => {
    expect(retainChoice({ kind: "ambiguous", projectIds: ["p", "q"] }, undefined)).toBeUndefined();
  });
});
