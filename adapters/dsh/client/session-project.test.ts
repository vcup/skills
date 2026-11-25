/**
 * The six verdicts, table-driven, plus the joins the resolver must refuse.
 *
 * The catalogue rows here are the **decoded** shape `decodeProjects` really produces:
 * `{ project_id, …, binding_id?, binding?: { native_workspace_ref, canonical_address,
 * active: true } }`. Rows that carry `binding_id` with no `binding` are the pre-descriptor Host
 * and must not be confused with "nothing is bound".
 *
 * Three tests exist specifically to catch a plausible wrong implementation:
 * - the address-mismatch test: two rows with the *same* `native_workspace_ref` but different
 *   `canonical_address` values must read as one match, because the ref is the identity and the
 *   Host resolves on `nativeWorkspaceRef` + `worldIdentity`, not on a path;
 * - the path-equality test: a matching `canonical_address` with a different ref is not a match;
 * - the no-descriptor test: a `binding_id`-only catalogue answers `unsupported`, not `unbound`,
 *   because "nothing is bound" is a claim the Client cannot make.
 *
 * @module adapters/dsh/client/session-project.test
 */
import { describe, expect, test } from "bun:test";
import { resolveSessionProject, workspaceOfSession, workspaceSnapshot, type SessionProject } from "./session-project.ts";

const workspace = (workspaceId: string, sessionIds: readonly string[], path = `/host/${workspaceId}`) => ({ workspaceId, path, title: workspaceId, sessionIds });
/** A decoded descriptor: the exact three keys, `active` the literal true. */
const descriptor = (native_workspace_ref: string, canonical_address = `/host/${native_workspace_ref}`) => ({ native_workspace_ref, canonical_address, active: true as const });
/** A catalogue row bound to a Workspace, as the descriptor-era Host sends it. */
const boundRow = (project_id: string, native_workspace_ref: string | undefined, overrides: Record<string, unknown> = {}) =>
  ({ project_id, binding_id: `binding-${project_id}`, ...(native_workspace_ref === undefined ? {} : { binding: descriptor(native_workspace_ref) }), ...overrides });

/** One table row: the inputs, and the exact verdict expected. */
interface Case {
  readonly name: string;
  readonly sessionId?: string;
  readonly items: readonly unknown[];
  /** `undefined` means the Host sent no `projects` list at all — not the same as an empty one. */
  readonly projects?: readonly unknown[];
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
    name: "unsupported: rows carry only binding_id (a descriptor-less Host)",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", binding_id: "binding-p" }, { project_id: "q", binding_id: "binding-q" }],
    expected: { kind: "unsupported" },
  },
  {
    name: "unsupported: rows carry no descriptor and no binding_id at all",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p" }, { project_id: "q" }],
    expected: { kind: "unsupported" },
  },
  {
    name: "unsupported: the Host sent no projects list at all",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: undefined,
    expected: { kind: "unsupported" },
  },
  {
    name: "unsupported: the workspace row has no usable identity",
    sessionId: "s-1",
    items: [{ path: "/host/ws-1", sessionIds: ["s-1"] }],
    projects: [boundRow("p", "ws-1")],
    expected: { kind: "unsupported" },
  },
  {
    name: "unsupported: a matching row with no project id cannot be named",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "", binding: descriptor("ws-1") }],
    expected: { kind: "unsupported" },
  },
  {
    name: "unsupported: a descriptor present but naming no workspace fails closed, no crash",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", binding: { native_workspace_ref: "", canonical_address: "/host/ws-1", active: true } }],
    expected: { kind: "unsupported" },
  },
  {
    name: "unsupported: a descriptor that is not an object at all fails closed",
    sessionId: "s-1",
    items: [workspace("ws-1", ["s-1"])],
    projects: [{ project_id: "p", binding: "ws-1" }],
    expected: { kind: "unsupported" },
  },
];

describe("Session project resolution", () => {
  for (const item of cases) {
    test(item.name, () => {
      const actual = resolveSessionProject({ sessionId: item.sessionId, workspaces: { items: item.items }, catalogue: { projects: item.projects } });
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
    const catalogue = { projects: [{ project_id: "legacy", binding_id: "binding-legacy" }, boundRow("p", "ws-1")] };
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
