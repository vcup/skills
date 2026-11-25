/**
 * The owner catalogue row, tested where it is *built* rather than where it is read.
 *
 * The join a session-scoped UI needs is "this Session's Workspace → this archive project". It
 * was unanswerable because the catalogue exposed only `binding_id`: that proves a project has
 * a binding, never which native Workspace the binding names. The row now also carries a
 * `binding` descriptor — `native_workspace_ref`, `canonical_address`, `active`.
 *
 * Tested at the producer because the *rule* is a Host fact, not a decoding choice: a row states
 * a descriptor only when exactly one binding is active, and says nothing at all otherwise.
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
const catalogueRow = (bindings: unknown[]) => ({
  project_id: "project-a", title: "Cache consistency", read_revision: "a".repeat(40),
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
    });
    // Exactly three facts: the claim, not the binding record. `worldIdentity`/`nativeSessionRef`/
    // `baseline` stay Host-side, and `nativeSessionRef` in particular names a Session.
    expect(Object.keys(descriptor.binding!).sort()).toEqual(["active", "canonical_address", "native_workspace_ref"]);
  });

  test("an unbound project carries no descriptor, so it cannot be mistaken for a bound one", () => {
    // A rebuild publishes `bindings: []`; the row must say so by saying nothing.
    expect(catalogueBinding(snapshot([]))).toEqual({});
    expect("binding" in catalogueBinding(snapshot([]))).toBe(false);
    // An inactive binding is not a mapping either — it is the history of one.
    expect(catalogueBinding(snapshot([binding({ active: false })]))).toEqual({});
  });

  test("two active bindings leave the descriptor absent instead of picking one", () => {
    // This is the `binding_ambiguous` state (`readTarget` refuses it). Choosing the first would
    // attribute the project to one of two workspaces with no evidence for either, so the row
    // stays silent and the reader treats it as un-attributable.
    const two = catalogueBinding(snapshot([binding(), binding({ bindingId: "binding-2", canonicalAddress: "/home/user/other", nativeWorkspaceRef: "workspace-2" })]));
    expect(two).toEqual({});
    // Even two bindings that agree on the workspace are ambiguous: the state is about the
    // mapping, not about whether the addresses happen to look consistent.
    expect(catalogueBinding(snapshot([binding(), binding({ bindingId: "binding-3" })]))).toEqual({});
  });

  test("the row a browser decodes keeps binding_id and gains the joinable descriptor", () => {
    const [card] = decodeProjects({ ok: true, value: { projects: [catalogueRow([binding()])] } });
    expect(card?.binding_id).toBe("binding-1");
    expect(card?.binding).toEqual({ native_workspace_ref: "workspace-1", canonical_address: "/home/user/projects/vcup-skills", active: true });
    // And the row now answers the actual question the tab asks.
    expect(joinWorkspace(WORKSPACE, [card!]).kind).toBe("bound");
  });

  test("an older Host's row still decodes, and the join reports it cannot say", () => {
    // The absent-tolerant path end to end: no descriptor on the wire at all.
    const legacy = { project_id: "project-a", title: "t", read_revision: "a".repeat(40), authorization_epoch: 3, capabilities: ["read"] };
    const [card] = decodeProjects({ ok: true, value: { projects: [legacy] } });
    expect("binding" in card!).toBe(false);
    expect(joinWorkspace(WORKSPACE, [card!])).toEqual({ kind: "unsupported" });
  });
});
