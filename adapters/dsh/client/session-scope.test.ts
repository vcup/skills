/**
 * One controller per session — including the leak the teardown gate will assert.
 *
 * The state that must not be shared is the controller's own `selected` project and its page
 * cursors, so these tests are written against two sessions that really do select different
 * projects: if the registry ever handed both of them the same instance, one selection would
 * clobber the other and the test below would fail rather than silently pass.
 *
 * @module adapters/dsh/client/session-scope.test
 */
import { describe, expect, test } from "bun:test";
import { SessionScopes } from "./session-scope.ts";
import { WorkspaceController } from "./controller.ts";
import type { ArchiveRemote, Fields, WatchHandle } from "./protocol.ts";

const R1 = "a".repeat(40);
const project = (id: string) => ({ project_id: id, title: `Project ${id}`, authorization_epoch: 1, read_revision: R1, capabilities: [] });

/** A Remote that answers one catalogue and never ends a watch, counting `projects` calls. */
function remote(ids: readonly string[] = ["p", "q"]) {
  const calls: Fields[] = [];
  const handle: WatchHandle = { dispose() {}, [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<unknown>>(() => {}) }) };
  const value: ArchiveRemote = {
    projects: async request => { calls.push(request); return { ok: true, value: { capabilities: ["initialize"], root_handles: ["default"], source_handles: [], destination_handles: [], current_owner: { kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" }, projects: ids.map(project) } }; },
    query: async () => ({ ok: true, value: { read_revision: R1, authorization_epoch: 1, items: [], completeness: "complete" } }),
    manage: async () => ({ ok: true, value: {} }),
    choose: async () => ({ ok: true, value: {} }),
    approve: async () => ({ ok: true, value: {} }),
    environment: async () => ({ ok: true, value: {} }),
    destinations: async () => ({ ok: true, value: [] }),
    watch: () => handle,
  };
  return { value, calls };
}

describe("SessionScopes", () => {
  test("memoises one controller per session id", () => {
    const scopes = new SessionScopes();
    const wire = remote();
    const first = scopes.forSession("s-1", wire.value);
    const again = scopes.forSession("s-1", wire.value);
    expect(first).toBeInstanceOf(WorkspaceController);
    expect(again).toBe(first);
    expect(scopes.activeCount()).toBe(1);
    scopes.disposeAll();
  });

  test("two sessions never share a controller, even over one Remote", () => {
    const scopes = new SessionScopes();
    const wire = remote();
    const one = scopes.forSession("s-1", wire.value);
    const two = scopes.forSession("s-2", wire.value);
    expect(one).not.toBe(two);
    expect(scopes.activeCount()).toBe(2);
    scopes.disposeAll();
  });

  test("refuses a blank session id instead of memoising a shared scope", () => {
    const scopes = new SessionScopes();
    const wire = remote();
    expect(() => scopes.forSession("", wire.value)).toThrow(/session identity/u);
    expect(() => scopes.forSession("   ", wire.value)).toThrow(/session identity/u);
    expect(scopes.activeCount()).toBe(0);
  });

  test("release disposes exactly one scope and is safe to repeat", () => {
    const scopes = new SessionScopes();
    const wire = remote();
    const one = scopes.forSession("s-1", wire.value);
    scopes.forSession("s-2", wire.value);
    expect(scopes.release("s-1")).toBe(true);
    expect(scopes.has("s-1")).toBe(false);
    expect(scopes.has("s-2")).toBe(true);
    expect(scopes.activeCount()).toBe(1);
    // A disposed controller refuses further work: `connection` returns early, so its snapshot
    // stays at the initial disconnected state rather than being republished.
    void one.connection(true);
    expect(one.getSnapshot().status).toBe("disconnected");
    // Second release, and an id the registry never held, are both no-ops.
    expect(scopes.release("s-1")).toBe(false);
    expect(scopes.release("never-seen")).toBe(false);
    expect(scopes.activeCount()).toBe(1);
    scopes.disposeAll();
  });

  test("a released session gets a fresh controller, not the disposed one", () => {
    const scopes = new SessionScopes();
    const wire = remote();
    const first = scopes.forSession("s-1", wire.value);
    scopes.release("s-1");
    const second = scopes.forSession("s-1", wire.value);
    expect(second).not.toBe(first);
    expect(scopes.activeCount()).toBe(1);
    scopes.disposeAll();
  });

  test("disposeAll is idempotent and leaves no scope behind", () => {
    const scopes = new SessionScopes();
    const wire = remote();
    const one = scopes.forSession("s-1", wire.value);
    scopes.forSession("s-2", wire.value);
    scopes.disposeAll();
    expect(scopes.activeCount()).toBe(0);
    scopes.disposeAll();
    expect(scopes.activeCount()).toBe(0);
    void one.connection(true);
    expect(one.getSnapshot().status).toBe("disconnected");
    expect(scopes.activeCount()).toBe(0);
  });

  /**
   * The gate's leak assertion: two sessions, two projects, one disposal, and zero left over.
   *
   * Written so a shared-instance implementation fails on the *behaviour*, not only on the
   * count: each session selects its own project and the survivor's snapshot is then checked.
   */
  test("two sessions, two projects: distinct state, one disposal, no leak", async () => {
    const scopes = new SessionScopes();
    const wire = remote(["p", "q"]);
    const a = scopes.forSession("session-a", wire.value);
    const b = scopes.forSession("session-b", wire.value);
    expect(a).not.toBe(b);
    expect(scopes.activeCount()).toBe(2);

    await a.connection(true);
    await b.connection(true);
    // Each controller reads the catalogue on its own connection: no shared instance could
    // produce two wire calls here.
    expect(wire.calls).toHaveLength(2);
    a.select("p");
    b.select("q");
    expect(a.getSnapshot().selected?.project_id).toBe("p");
    expect(b.getSnapshot().selected?.project_id).toBe("q");
    expect(a.getSnapshot().projects).toHaveLength(2);

    // Release one: the other keeps working, with its own selection intact.
    expect(scopes.release("session-a")).toBe(true);
    expect(a.getSnapshot().status).toBe("disconnected");
    await b.refreshProjects();
    expect(b.getSnapshot().status).toBe("ready");
    expect(b.getSnapshot().selected?.project_id).toBe("q");
    expect(b.getSnapshot().projects.map(item => item.project_id)).toEqual(["p", "q"]);
    expect(scopes.activeCount()).toBe(1);

    scopes.disposeAll();
    expect(scopes.activeCount()).toBe(0);
    expect(b.getSnapshot().status).toBe("disconnected");
  });

  test("keeps the controller class untouched: an overridable factory receives the Remote", () => {
    const wire = remote();
    const seen: ArchiveRemote[] = [];
    const scopes = new SessionScopes({ create: value => { seen.push(value); return new WorkspaceController(value, () => "op-fixed"); } });
    const one = scopes.forSession("s-1", wire.value);
    const two = scopes.forSession("s-2", wire.value);
    expect(seen).toEqual([wire.value, wire.value]);
    expect(one).toBeInstanceOf(WorkspaceController);
    expect(two).not.toBe(one);
    scopes.disposeAll();
  });
});
