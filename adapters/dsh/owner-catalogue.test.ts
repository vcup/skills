/**
 * The owner catalogue row, tested where it is *built* rather than where it is read.
 *
 * The join a session-scoped UI needs is "this Session's Workspace → this archive project". It
 * was unanswerable because the catalogue exposed only `binding_id`: that proves a project has
 * a binding, never which native Workspace the binding names. The row now also carries a
 * `binding` descriptor — `native_workspace_ref`, `canonical_address`, `active` — **and, when
 * there is no single active binding, the explicit statement `binding: null` plus a
 * `binding_state` saying whether that is *none* or *several*.**
 *
 * Tested at the producer because the *rule* is a Host fact, not a decoding choice.
 * `store.resolve`/`readTarget` refuse the other two states (`binding_required` with none,
 * `binding_ambiguous` with several), so a row that guessed would disagree with the Host that
 * serves it. `catalogueBinding` is pure and takes a snapshot, so this needs neither a DSH
 * install nor an archive on disk; the Remote's guard and packaging are covered separately in
 * `owner-remote.test.ts`.
 *
 * @module adapters/dsh/owner-catalogue.test
 */
import { describe, expect, test } from "bun:test";
import { catalogueBinding } from "./store/index.ts";
import { decodeProjects, joinWorkspace } from "./client/protocol.ts";
import { resolveSessionProject } from "./client/session-project.ts";

/** A minimal snapshot, shaped as `decodeSnapshot` produces it. */
const snapshot = (bindings: unknown[]) => ({
  archiveId: "archive", projectId: "project-a", title: "Cache consistency",
  revision: "a".repeat(40), sequence: 1, formatVersion: 2, rendererVersion: "1",
  policy: { epoch: 3, grants: [], paused: false }, bindings, objects: [],
}) as never;

/** One stored binding, spelled the way the snapshot schema stores it. */
const binding = (overrides: Record<string, unknown> = {}) => ({
  bindingId: "binding-1", worldIdentity: "host",
  canonicalAddress: "/home/user/projects/vcup-skills",
  nativeWorkspaceRef: "workspace-1", active: true, ...overrides,
});

/** A catalogue row exactly as both emission sites build it. */
const catalogueRow = (bindings: unknown[], projectId = "project-a") => ({
  project_id: projectId, title: "Cache consistency", read_revision: "a".repeat(40),
  authorization_epoch: 3, capabilities: ["read", "write"],
  ...(bindings.some(item => (item as { active?: boolean }).active) ? { binding_id: "binding-1" } : {}),
  ...catalogueBinding(snapshot(bindings)),
});

const WORKSPACE = { workspaceId: "workspace-1", path: "/home/user/projects/vcup-skills" };

describe("the catalogue's active-binding descriptor", () => {
  test("an active binding puts the workspace reference and canonical address on the row", () => {
    const descriptor = catalogueBinding(snapshot([binding()]));
    expect(descriptor).toEqual({
      binding: { native_workspace_ref: "workspace-1", canonical_address: "/home/user/projects/vcup-skills", active: true },
      binding_state: "active",
    });
    // Exactly three facts: the claim, not the binding record. `worldIdentity`/`nativeSessionRef`/
    // `baseline` stay Host-side, and `nativeSessionRef` in particular names a Session.
    expect(Object.keys(descriptor.binding!).sort()).toEqual(["active", "canonical_address", "native_workspace_ref"]);
  });

  test("an unbound project says so: binding null with state none, never a missing field", () => {
    // A rebuild publishes `bindings: []`. The row must state that, because an *absent* field
    // means "this Host is older than the field" — a different message, and one that used to
    // hide the owner's bootstrap path behind "this Host cannot say".
    expect(catalogueBinding(snapshot([]))).toEqual({ binding: null, binding_state: "none" });
    expect("binding" in catalogueBinding(snapshot([]))).toBe(true);
    // An inactive binding is not a mapping either — it is the history of one.
    expect(catalogueBinding(snapshot([binding({ active: false })]))).toEqual({ binding: null, binding_state: "none" });
  });

  test("two active bindings say multiple instead of picking one or going silent", () => {
    // This is the `binding_ambiguous` state (`readTarget` refuses it). Choosing the first would
    // attribute the project to one of two workspaces with no evidence for either; going silent
    // would hide the project from the join entirely, so the tab could show a *different*
    // project while the Host refuses this one. So the row states that it cannot be attributed.
    const two = catalogueBinding(snapshot([binding(), binding({ bindingId: "binding-2", canonicalAddress: "/home/user/other", nativeWorkspaceRef: "workspace-2" })]));
    expect(two).toEqual({ binding: null, binding_state: "multiple" });
    // Even two bindings that agree on the workspace are ambiguous: the state is about the
    // mapping, not about whether the addresses happen to look consistent.
    expect(catalogueBinding(snapshot([binding(), binding({ bindingId: "binding-3" })]))).toEqual({ binding: null, binding_state: "multiple" });
  });

  test("the row a browser decodes keeps binding_id and gains the joinable descriptor", () => {
    const [card] = decodeProjects({ ok: true, value: { projects: [catalogueRow([binding()])] } });
    expect(card?.binding_id).toBe("binding-1");
    expect(card?.binding).toEqual({ native_workspace_ref: "workspace-1", canonical_address: "/home/user/projects/vcup-skills", active: true });
    expect(card?.binding_state).toBe("active");
    // And the row now answers the actual question the tab asks.
    expect(joinWorkspace(WORKSPACE, [card!]).kind).toBe("bound");
    expect(resolveSessionProject({ sessionId: "s-1", workspaces: { items: [{ ...WORKSPACE, sessionIds: ["s-1"] }] }, catalogue: { projects: [card!] } }))
      .toEqual({ kind: "bound", projectId: "project-a" });
  });

  test("a stated-unbound row decodes as null and resolves to unbound, not unsupported", () => {
    // Finding 3, end to end: the single genuinely-unbound project on a descriptor-era Host.
    // Before the statement existed, this row had no `binding`, the resolver saw no descriptor
    // anywhere and answered `unsupported`, so the owner never reached the bootstrap.
    const [card] = decodeProjects({ ok: true, value: { projects: [catalogueRow([], "project-only")] } });
    expect(card?.binding).toBeNull();
    expect("binding" in card!).toBe(true);
    expect(card?.binding_state).toBe("none");
    expect(resolveSessionProject({ sessionId: "s-1", workspaces: { items: [{ ...WORKSPACE, sessionIds: ["s-1"] }] }, catalogue: { projects: [card!] } }))
      .toEqual({ kind: "unbound" });
  });

  test("a stated-multiple row decodes as null+multiple and never lets a second project bind alone", () => {
    // Finding 2, end to end: the reviewer's exact scenario. `project-a` is cleanly bound to
    // ws-1; `project-b` has two active bindings, one of which names ws-1. The Host would refuse
    // with `binding_ambiguous`; the client must not answer `{kind:'bound', projectId:'project-a'}`
    // with confidence.
    const [clean, several] = decodeProjects({ ok: true, value: { projects: [
      catalogueRow([binding()], "project-a"),
      catalogueRow([binding({ bindingId: "binding-p-b", nativeWorkspaceRef: "workspace-1" }), binding({ bindingId: "binding-p-b-2", nativeWorkspaceRef: "workspace-9" })], "project-b"),
    ] } });
    expect(several?.binding).toBeNull();
    expect(several?.binding_state).toBe("multiple");
    expect(joinWorkspace(WORKSPACE, [clean!, several!])).toEqual({ kind: "unsupported" });
    expect(resolveSessionProject({ sessionId: "s-1", workspaces: { items: [{ ...WORKSPACE, sessionIds: ["s-1"] }] }, catalogue: { projects: [clean!, several!] } }))
      .toEqual({ kind: "unsupported", reason: "unattributable-candidate" });
  });

  test("an older Host's row still decodes, and the join reports it cannot say", () => {
    // The absent-tolerant path end to end: no descriptor on the wire at all. This is the *only*
    // state that means "this Host cannot say", which is why it must stay distinct from `null`.
    const legacy = { project_id: "project-a", title: "t", read_revision: "a".repeat(40), authorization_epoch: 3, capabilities: ["read"] };
    const [card] = decodeProjects({ ok: true, value: { projects: [legacy] } });
    expect("binding" in card!).toBe(false);
    expect("binding_state" in card!).toBe(false);
    expect(joinWorkspace(WORKSPACE, [card!])).toEqual({ kind: "unsupported" });
    expect(resolveSessionProject({ sessionId: "s-1", workspaces: { items: [{ ...WORKSPACE, sessionIds: ["s-1"] }] }, catalogue: { projects: [card!] } }))
      .toEqual({ kind: "unsupported", reason: "host-cannot-say" });
  });
});
