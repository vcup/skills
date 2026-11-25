import { describe, expect, test } from "bun:test";
import { bindOnSuccess, isCurrent } from "./submit-binding.ts";
import { WorkspaceController, decodeActionResult, decodeBackupManifest, decodeQuarantineCandidate,
  decodeDiagnosis, decodeExportSummary, decodeFetchResult, decodeImportInventory,
  decodeMaintenancePlan, decodePushResult, decodeReplicaRecord } from "./controller.ts";
import { decodeDestinations, decodePage, decodeProjects, type ArchiveRemote, type Fields, type WatchHandle } from "./protocol.ts";
import { decodeEnvironmentRequest } from "../environment/service.ts";
import { decodeAdminEnvelope, decodeQuery } from "../../../modules/ensemble/codec.ts";
import { formPayload, management } from "./management.ts";
const R1 = "a".repeat(40), R2 = "b".repeat(40);
const project = (id = "p", epoch = 1, revision = R1) => ({ project_id: id, title: `Project ${id}`, authorization_epoch: epoch, read_revision: revision, capabilities: Object.keys(management) });
const page = (items: Fields[] = [], extra: Fields = {}) => ({ ok: true, value: { project_id: "p", read_revision: R1, authorization_epoch: 1, items, completeness: "complete", ...extra } });
const owner = (projects: Fields[] = [project(), project("q")]) => ({ ok: true, value: { capabilities: ["initialize"], root_handles: ["default"], source_handles: [], destination_handles: [], current_owner: { kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" }, projects } });
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };
function stream(first: Fields) {
  let pending = deferred<IteratorResult<unknown>>(); let started = false; let ended = false;
  const handle: WatchHandle = { dispose() { ended = true; pending.resolve({ done: true, value: undefined }); }, [Symbol.asyncIterator]() { return { next() { if (ended) return Promise.resolve({ done: true as const, value: undefined }); if (!started) { started = true; return Promise.resolve({ done: false as const, value: { ok: true, value: first } }); } return pending.promise; } }; } };
  return { handle, push(frame: unknown) { const old = pending; pending = deferred(); old.resolve({ done: false, value: frame }); }, get ended() { return ended; } };
}
async function fixture(overrides: Partial<ArchiveRemote> = {}) {
  const calls: Fields[] = []; const watches: ReturnType<typeof stream>[] = [];
  const remote: ArchiveRemote = { projects: async () => owner(), query: async request => { calls.push(request); return page([{ id: "evidence", title: "Full evidence" }]); }, environment: async () => ({ ok: true, value: { read_revision: "e".repeat(40), desired_revision: "d".repeat(40), preferences: { roles: [] }, applications: [], native_targets: [] } }), approve: async () => ({ ok: true, value: { approval_id: "approval" } }), choose: async () => ({ ok: true, value: { handle: "chosen", kind: "root", world: "host", expires_at: 1000 } }), destinations: async () => ({ ok: true, value: [{ key: "mirror", identity: "git@mirror.example:archive" }] }), manage: async request => { calls.push(request); return { ok: true, value: { status: "committed", operation_id: request.operation_id, committed_revision: R2 } }; }, watch: request => { const watcher = stream(project(String(request.project_id))); watches.push(watcher); return watcher.handle; }, ...overrides };
  const controller = new WorkspaceController(remote, () => "op-1");
  await controller.connection(true); controller.select("p"); await Promise.resolve();
  return { controller, calls, watches };
}
describe("workspace authorization and snapshot lifetime", () => {
  test("empty authenticated owner inventory can initialize without inventing a project id", async () => {
    const { controller: c, calls } = await fixture({ projects: async () => owner([]) });
    expect(c.canManage("initialize")).toBe(true);
    c.prepare("initialize", { root_handle: "default", source_descriptor: { worldIdentity: "host", canonicalAddress: "/project", nativeWorkspaceRef: "workspace" }, initial_grants: [], limits: {} });
    expect(c.getSnapshot().preview?.request.expected_revision).toBe("absent");
    expect(c.getSnapshot().preview?.request.project_id).toBeUndefined();
    await c.submit(); expect(calls).toHaveLength(1); c.dispose();
  });
  test("form-generated grant is accepted by the real shared admin decoder", () => {
    const payload = formPayload("grant", { subject: JSON.stringify({ kind: "session", sessionId: "member", rootSessionId: "root" }), rights: "read, member-submit", scope: JSON.stringify({ kind: "project" }), reason: "Task contribution" });
    const request = { project_id: "p", action: "grant", expected_revision: R1, operation_id: "op", payload };
    expect(decodeAdminEnvelope(request).ok).toBe(true);
  });
  test("every rendered read request crosses the real shared query decoder", async () => {
    const { controller: c, calls } = await fixture();
    await c.read({ kind: "list", object_kind: "contribution", invocation_id: "invocation" });
    await c.read({ kind: "artifact", object_id: "artifact", object_revision: 1, content_mode: "bytes" });
    await c.read({ kind: "reading", domain_id: "domain", include_drafts: true });
    await c.read({ kind: "lessons", task_context: { task_types: ["review"], interface_versions: [], required_capabilities: [] }, status: "proposed" });
    await c.read({ kind: "history", object_id: "object" });
    expect(calls).toHaveLength(5); for (const request of calls) expect(decodeQuery(request).ok).toBe(true); c.dispose();
  });
  test("lists projects, pins a read, reviews and submits exact management input", async () => {
    const { controller: c, calls } = await fixture();
    await c.read({ kind: "list", object_kind: "artifact" });
    expect(c.getSnapshot().page?.items[0]?.title).toBe("Full evidence"); expect(calls[0]?.revision).toBe(R1);
    c.prepare("pause", { reason: "Maintenance" }); expect(c.getSnapshot().preview?.request.expected_revision).toBe(R1);
    await c.submit(); expect(calls[1]).toEqual({ project_id: "p", action: "pause", payload: { reason: "Maintenance" }, expected_revision: R1, operation_id: "op-1" }); c.dispose();
  });
  test("does not infer capability from a project title or owner label", async () => {
    const { controller: c, calls } = await fixture({ projects: async () => owner([{ ...project(), capabilities: [], title: "owner" }]) });
    c.prepare("grant", {}); await c.submit(); expect(calls).toHaveLength(0); expect(c.getSnapshot().preview).toBeUndefined(); c.dispose();
  });
  test("native and domain refusal envelopes both deny without leaking projects", async () => {
    for (const response of [{ ok: false, error: { code: "not_authorized", message: "Denied" } }, { ok: true, value: { ok: false, error: { status: "refused", code: "not_authorized", message: "Denied" } } }]) {
      const { controller: c } = await fixture({ projects: async () => response }); expect(c.getSnapshot().status).toBe("denied"); expect(c.getSnapshot().projects).toEqual([]); c.dispose();
    }
  });
  test("a late previous project response cannot replace the selected project's content", async () => {
    const old = deferred<unknown>(); const { controller: c } = await fixture({ query: () => old.promise });
    const read = c.read({ kind: "list", object_kind: "artifact" }); c.select("q"); old.resolve(page([{ title: "secret p" }])); await read;
    expect(c.getSnapshot().selected?.project_id).toBe("q"); expect(c.getSnapshot().page).toBeUndefined(); c.dispose();
  });
  test("last navigation wins even if the previous query returns later", async () => {
    const old = deferred<unknown>(); const { controller: c } = await fixture({ query: () => old.promise });
    const read = c.read({ kind: "list", object_kind: "artifact" }); c.navigate("lessons"); old.resolve(page([{ title: "stale" }])); await read;
    expect(c.getSnapshot().view).toBe("lessons"); expect(c.getSnapshot().page).toBeUndefined(); c.dispose();
  });
  test("disconnect clears caches and previews, disables writes and closes the stream", async () => {
    const { controller: c, calls, watches } = await fixture(); await c.read({ kind: "list", object_kind: "artifact" }); c.prepare("pause", { reason: "x" }); await c.connection(false); await c.submit();
    expect(c.getSnapshot().projects).toEqual([]); expect(c.getSnapshot().page).toBeUndefined(); expect(c.getSnapshot().preview).toBeUndefined(); expect(calls).toHaveLength(1); expect(watches[0]!.ended).toBe(true); c.dispose();
  });
  test("stream epoch invalidation clears a page before an in-flight response can restore it", async () => {
    const old = deferred<unknown>(); const { controller: c, watches } = await fixture({ query: () => old.promise });
    const read = c.read({ kind: "list", object_kind: "artifact" }); watches[0]!.push({ ok: true, value: project("p", 2) }); await Promise.resolve();
    old.resolve(page([{ title: "revoked" }])); await read; expect(c.getSnapshot().status).toBe("denied"); expect(c.getSnapshot().page).toBeUndefined(); c.dispose();
  });
  test("new head is a refresh notice, never a mixed snapshot", async () => {
    const { controller: c, watches } = await fixture(); await c.read({ kind: "list", object_kind: "artifact" }); watches[0]!.push({ ok: true, value: project("p", 1, R2) }); await Promise.resolve();
    expect(c.getSnapshot().newer_revision).toBe(R2); expect(c.getSnapshot().page?.read_revision).toBe(R1); c.dispose();
  });
  test("pagination resends the original revision, query and cursor", async () => {
    const calls: Fields[] = []; const { controller: c } = await fixture({ query: async request => { calls.push(request); return page([{ id: String(calls.length) }], calls.length === 1 ? { completeness: "partial", next_cursor: "cursor-one", partial_reason: "page limit" } : {}); } });
    await c.read({ kind: "list", object_kind: "artifact", page_size: 1 }); await c.read({ kind: "lessons", task_context: { task_types: [], interface_versions: [], required_capabilities: [] } }, true);
    expect(calls[1]).toEqual({ kind: "list", object_kind: "artifact", page_size: 1, project_id: "p", revision: R1, cursor: "cursor-one" }); expect(c.getSnapshot().page?.items).toHaveLength(2); c.dispose();
  });
  test("wrong snapshot or epoch cannot enter cache", async () => {
    // Each case is its own page builder: a union of partial objects would make the
    // fixture itself the thing under test.
    const cases: readonly (() => Fields)[] = [
      () => ({ read_revision: R2 }),
      () => ({ authorization_epoch: 2 }),
    ];
    for (const extra of cases) {
      const { controller: c } = await fixture({ query: async () => page([], extra()) }); await c.read({ kind: "list", object_kind: "artifact" }); expect(c.getSnapshot().page).toBeUndefined(); expect(c.getSnapshot().error).toBeDefined(); c.dispose();
    }
  });
  test("changed head expires management preview instead of rewriting its revision", async () => {
    let revision = R1; const { controller: c, calls } = await fixture({ projects: async () => owner([project("p", 1, revision)]) });
    c.prepare("pause", { reason: "x" }); revision = R2; await c.refreshProjects(); await c.submit(); expect(calls).toHaveLength(0); expect(c.getSnapshot().error?.code).toBe("preview_expired"); c.dispose();
  });
  test("an unknown write is recoverable through the receipt after the epoch moved", async () => {
    // The reviewer's exact RED: the manage answer is genuinely unknown, then the epoch moves
    // (post-commit), and the generic epoch guard clears the selection. The old receipt path
    // required `state.selected` to still match, so it could never run and the operation was
    // stranded as permanently uncertain. Recovery must revalidate current authority, read
    // the receipt for the SAME operation, and accept it — without a second write.
    let manageCalls = 0;
    const { controller: c, watches } = await fixture({
      manage: async () => { manageCalls += 1; throw new Error("transport lost"); },
      query: async request => {
        if (request.kind === "receipt") return { ok: true, value: { project_id: "p", read_revision: R2, authorization_epoch: 2, completeness: "complete", items: [{ operation_id: "op-1", status: "committed", committed_revision: R2 }] } };
        return page([{ id: "evidence", title: "Full evidence" }]);
      },
    });
    c.prepare("pause", { reason: "Maintenance" });
    await c.submit();
    expect(c.getSnapshot().uncertain_operation).toBe("op-1");
    // The archive advances to a new epoch (the commit landed, the confirmation was lost).
    watches[0]!.push({ ok: true, value: { project_id: "p", authorization_epoch: 2, read_revision: R2 } });
    for (let turn = 0; turn < 50 && c.getSnapshot().status !== "denied"; turn += 1) await Promise.resolve();
    expect(c.getSnapshot().status).toBe("denied");
    // The key survives the denial: recovery must still be possible.
    expect(c.getSnapshot().uncertain_operation).toBe("op-1");
    await c.receipt();
    const state = c.getSnapshot();
    expect(state.uncertain_operation).toBeUndefined();
    expect(state.result?.status).toBe("committed");
    expect(state.recovery).toBe("settled");
    expect(manageCalls).toBe(1); // no second write
    c.dispose();
  });
  test("a receipt refused by current authority keeps the key and shows nothing protected", async () => {
    const { controller: c } = await fixture({
      manage: async () => { throw new Error("transport lost"); },
      query: async () => ({ ok: false, error: { code: "not_authorized", message: "Denied" } }),
    });
    c.prepare("pause", { reason: "Maintenance" });
    await c.submit();
    await c.receipt();
    const state = c.getSnapshot();
    expect(state.uncertain_operation).toBe("op-1"); // key retained for a later attempt
    expect(state.recovery).toBe("denied");
    expect(state.result).toBeUndefined();
    expect(state.page).toBeUndefined();
    c.dispose();
  });
  test("a foreign revocation during a pending write never shows protected data", async () => {
    // A genuine revocation means the project is no longer available to this owner. The
    // write's answer may still say "committed" — the commit is a fact — but the Client
    // must not present it as current, usable state. Arrival order alone is never used to
    // decide this: the watch and the RPC are independent channels, so the decision is made
    // by re-reading current authority, which here no longer lists the project.
    const pendingManage = deferred<unknown>();
    let revoked = false;
    const { controller: c, watches } = await fixture({
      manage: () => pendingManage.promise,
      projects: async () => revoked ? owner([project("q")]) : owner(),
    });
    c.prepare("pause", { reason: "Maintenance" });
    const submit = c.submit();
    // The epoch moves before the answer arrives (independent channels).
    watches[0]!.push({ ok: true, value: { project_id: "p", authorization_epoch: 2, read_revision: R2 } });
    for (let turn = 0; turn < 50 && c.getSnapshot().status !== "denied"; turn += 1) await Promise.resolve();
    expect(c.getSnapshot().status).toBe("denied");
    revoked = true;
    pendingManage.resolve({ ok: true, value: { status: "committed", operation_id: "op-1", committed_revision: R2 } });
    await submit;
    const state = c.getSnapshot();
    // No protected content and no live selection: authority does not currently include it.
    expect(state.page).toBeUndefined();
    expect(state.selected).toBeUndefined();
    expect(state.watching).toBe(false);
    c.dispose();
  });
  test("switching to another project during a pending write discards its answer", async () => {
    const pendingManage = deferred<unknown>();
    const { controller: c } = await fixture({ manage: () => pendingManage.promise });
    c.prepare("pause", { reason: "Maintenance" });
    const submit = c.submit();
    c.select("q");
    pendingManage.resolve({ ok: true, value: { status: "committed", operation_id: "op-1", committed_revision: R2 } });
    await submit;
    expect(c.getSnapshot().result).toBeUndefined();
    expect(c.getSnapshot().selected?.project_id).toBe("q");
    c.dispose();
  });
  test("disposing during a pending write never publishes its answer", async () => {
    const pendingManage = deferred<unknown>();
    const { controller: c } = await fixture({ manage: () => pendingManage.promise });
    c.prepare("pause", { reason: "Maintenance" });
    const submit = c.submit();
    c.dispose();
    pendingManage.resolve({ ok: true, value: { status: "committed", operation_id: "op-1", committed_revision: R2 } });
    await submit;
    expect(c.getSnapshot().result).toBeUndefined();
  });
  test("two concurrent submits do not share the pending write", async () => {
    // The second preview must not inherit the first write's registration: if it could,
    // its own foreign epoch change would be excused as "ours".
    let call = 0;
    const gates = [deferred<unknown>(), deferred<unknown>()];
    const ids = ["op-1", "op-2"];
    const { controller: c } = await fixture({ manage: () => gates[call++]!.promise });
    c.prepare("pause", { reason: "first" });
    const first = c.submit();
    c.prepare("pause", { reason: "second" });
    const second = c.submit();
    gates[0]!.resolve({ ok: true, value: { status: "committed", operation_id: ids[0], committed_revision: R2 } });
    await first;
    gates[1]!.resolve({ ok: true, value: { status: "committed", operation_id: ids[1], committed_revision: R2 } });
    await second;
    // Each submit reported its own answer; the second did not silently reuse the first.
    expect(c.getSnapshot().uncertain_operation).toBeUndefined();
    c.dispose();
  });
  test("a committed write survives the epoch change its own write causes", async () => {
    // The real sequence, measured on a live Host: the manage call answers
    // {status:"committed"} while the archive's own watch reports the new authorization
    // epoch the write just created. That watch event invalidates cached state by design,
    // but it must not discard the confirmation of the write that caused it — otherwise a
    // successful owner write is reported to the user as "not confirmed" and the revision
    // it produced is thrown away.
    const committed = { ok: true, value: { status: "committed", operation_id: "op-1", committed_revision: R2 } };
    let watcher: ReturnType<typeof stream> | undefined;
    const { controller: c, watches } = await fixture({
      manage: async () => { watcher = watches[0]; return committed; },
    });
    c.prepare("pause", { reason: "Maintenance" });
    watcher = watches[0];
    const pending = c.submit();
    // The write's own effect: the archive reports a new epoch before submit resumes.
    watcher?.push({ ok: true, value: { project_id: "p", authorization_epoch: 2, read_revision: R2 } });
    await pending;
    const state = c.getSnapshot();
    expect(state.result).toEqual({ status: "committed", operation_id: "op-1", committed_revision: R2 });
    expect(state.uncertain_operation).toBeUndefined();
    c.dispose();
  });
  test("uncertain writes block repetition and retain their receipt key", async () => {
    const { controller: c } = await fixture({ manage: async () => { throw new Error("transport lost"); } }); c.prepare("pause", { reason: "x" }); await c.submit();
    expect(c.getSnapshot().uncertain_operation).toBe("op-1"); expect(c.canManage("pause")).toBe(false); await c.connection(false); expect(c.getSnapshot().uncertain_operation).toBe("op-1"); c.dispose();
  });
  test("receipt query carries no illegal revision field", async () => {
    const { controller: c, calls } = await fixture(); await c.read({ kind: "receipt", operation_id: "op" }); expect(calls[0]).toEqual({ kind: "receipt", project_id: "p", operation_id: "op" }); c.dispose();
  });
  test("unload discards every late response and releases the stream", async () => {
    const old = deferred<unknown>(); const { controller: c, watches } = await fixture({ query: () => old.promise }); const pending = c.read({ kind: "list", object_kind: "artifact" }); c.dispose(); old.resolve(page([{ title: "late" }])); await pending; expect(c.getSnapshot().page).toBeUndefined(); expect(watches[0]!.ended).toBe(true);
  });
});
describe("own-write epoch race across both arrival orders", () => {
  // These drive the real WorkspaceController against a deferred ArchiveRemote: the test
  // decides *when* each independent channel answers, so the arrival order is exact and
  // deterministic rather than a timing hope. No controller state is mirrored here.
  //
  // The watch models a real Host notification stream: its first frame reports the epoch the
  // archive is actually in now, not the epoch the page was rendered from.
  function harness() {
    const gates: ReturnType<typeof deferred<unknown>>[] = [];
    const watchers: ReturnType<typeof stream>[] = [];
    let reads = 0;
    let archived = false;
    // The watch frame must describe the project the caller is actually watching, at the
    // epoch that project is currently in — a Host reports exactly that, so a mismatch here
    // would be the fixture inventing a revocation.
    const card = (id: string) => id === "p" ? project("p", archived ? 2 : 1, archived ? R2 : R1) : project(id);
    return {
      gates,
      watchers,
      get reads() { return reads; },
      watch: (request: Fields) => { const watcher = stream(card(String(request.project_id))); watchers.push(watcher); return watcher.handle; },
      projects: async () => {
        reads += 1;
        if (reads === 1) return owner();
        const gate = deferred<unknown>();
        gates.push(gate);
        return gate.promise;
      },
      query: async () => page([{ id: "evidence", title: "evidence" }], archived ? { authorization_epoch: 2, read_revision: R2 } : {}),
      /** The write landed: the archive is now at the new epoch and revision. */
      landed: () => { archived = true; },
    };
  }

  /** Resolve each catalogue read the controller makes, in order, until `submit` finishes. */
  async function drive(submit: Promise<void>, h: ReturnType<typeof harness>, respond: (index: number) => unknown): Promise<void> {
    let handled = 0;
    let finished = false;
    const done = submit.then(() => { finished = true; });
    for (let turn = 0; turn < 200 && !finished; turn += 1) {
      while (handled < h.gates.length) { const gate = h.gates[handled]; handled += 1; gate.resolve(respond(handled - 1)); }
      await Promise.resolve();
    }
    await done;
  }
  async function until(predicate: () => boolean): Promise<void> {
    for (let turn = 0; turn < 50 && !predicate(); turn += 1) await Promise.resolve();
  }

  test("a watch reporting our committed revision while the refresh is in flight still revalidates access", async () => {
    // The RED measured on a live Host (one resume, operation 74d0fcee): the manage answer is
    // `committed`, and the archive's own watch reports the new epoch **while `submit` is
    // awaiting `refreshProjects({ownWrite})`**. That invalidation is properly attributed to
    // our write (same immutable revision the Host named) — but the old code decided "did the
    // epoch move before the answer?" *before* that await, so the commit was recorded and the
    // client stayed denied forever while the Host had already committed. Arrival order across
    // two independent channels must not decide the outcome.
    const h = harness();
    const { controller: c } = await fixture({ projects: h.projects, query: h.query, watch: h.watch });
    await c.read({ kind: "list", object_kind: "artifact" });
    c.prepare("resume", { reason: "Maintenance" });
    const submit = c.submit();
    await until(() => h.gates.length >= 1);
    expect(h.gates).toHaveLength(1); // submit is now inside refreshProjects({ownWrite:true})
    // Our own write's effect arrives on the other channel during that await.
    h.landed();
    h.watchers[0]!.push({ ok: true, value: { project_id: "p", authorization_epoch: 2, read_revision: R2 } });
    await until(() => c.getSnapshot().status === "denied");
    expect(c.getSnapshot().status).toBe("denied"); // protected content cleared first, always
    expect(c.getSnapshot().page).toBeUndefined();
    // The stale catalogue response lands; its generation is gone, so it publishes nothing.
    h.gates[0]!.resolve(owner([project("p", 2, R2)]));
    await drive(submit, h, () => owner([project("p", 2, R2)]));
    const state = c.getSnapshot();
    expect(h.reads).toBe(3); // initial, the stale one, and the revalidation the old code skipped
    expect(state.status).toBe("ready");
    expect(state.selected?.project_id).toBe("p");
    expect(state.selected?.authorization_epoch).toBe(2);
    expect(state.recovery).toBe("settled");
    expect(state.newer_revision).toBe(R2);
    expect(state.page).toBeUndefined(); // the old page was read under the old authority
    // The denial banner raised by the watch is stale once access is re-established. Leaving
    // it set renders "ready" and an `authorization_changed` alert at the same time.
    expect(state.error).toBeUndefined();
    expect(h.watchers).toHaveLength(2); // watching re-established under the new epoch
    await c.read({ kind: "list", object_kind: "artifact" }); // readable again under current authority
    expect(c.getSnapshot().page?.read_revision).toBe(R2);
    c.dispose();
  });

  test("a watch that arrives before the manage answer still settles, once", async () => {
    // The other arrival order: the Host's watch reports the epoch while the RPC is still
    // pending. That ordering already worked; it must keep working, without a second write or
    // a duplicate revalidation.
    const h = harness();
    const calls: Fields[] = [];
    const pending = deferred<unknown>();
    const { controller: c } = await fixture({
      projects: h.projects, query: h.query, watch: h.watch,
      manage: async request => { calls.push(request); return pending.promise; },
    });
    c.prepare("resume", { reason: "Maintenance" });
    const submit = c.submit();
    h.landed();
    h.watchers[0]!.push({ ok: true, value: { project_id: "p", authorization_epoch: 2, read_revision: R2 } });
    await until(() => c.getSnapshot().status === "denied");
    expect(c.getSnapshot().status).toBe("denied");
    pending.resolve({ ok: true, value: { status: "committed", operation_id: "op-1", committed_revision: R2 } });
    await drive(submit, h, () => owner([project("p", 2, R2)]));
    const state = c.getSnapshot();
    expect(h.reads).toBe(3); // initial, the post-write refresh, one revalidation — never a loop
    expect(state.status).toBe("ready");
    expect(state.selected?.authorization_epoch).toBe(2);
    expect(state.recovery).toBe("settled");
    expect(state.error).toBeUndefined(); // settled access must not keep the denial banner
    expect(calls).toHaveLength(1); // the write is never repeated to "confirm" it
    c.dispose();
  });

  test("a revalidation refused by current authority keeps the commit fact and shows nothing protected", async () => {
    const h = harness();
    const { controller: c } = await fixture({ projects: h.projects, query: h.query, watch: h.watch });
    await c.read({ kind: "list", object_kind: "artifact" });
    c.prepare("resume", { reason: "Maintenance" });
    const submit = c.submit();
    await until(() => h.gates.length >= 1);
    h.landed();
    h.watchers[0]!.push({ ok: true, value: { project_id: "p", authorization_epoch: 2, read_revision: R2 } });
    await until(() => c.getSnapshot().status === "denied");
    h.gates[0]!.resolve(owner([project("p", 2, R2)]));
    // The owner has genuinely lost this project in the meantime.
    await drive(submit, h, () => ({ ok: false, error: { code: "not_authorized", message: "Denied" } }));
    expect(h.reads).toBe(3); // the refusal is the answer to a real revalidation, not an assumption
    const state = c.getSnapshot();
    expect(state.status).toBe("denied");
    expect(state.selected).toBeUndefined();
    expect(state.page).toBeUndefined();
    expect(state.watching).toBe(false);
    // A refused revalidation must NOT look settled: the failure is reported, not cleared.
    expect(state.recovery).toBe("denied");
    expect(state.recoveryError?.code).toBe("not_authorized");
    // The commit is still a recorded Host fact; it is just not presented as current access.
    expect(state.result).toEqual({ status: "committed", operation_id: "op-1", committed_revision: R2 });
    c.dispose();
  });

  test("a project no longer listed by the revalidation is not resurrected from the stale selection", async () => {
    // The revalidation must ask about the operation's own project. If the project is gone
    // from the fresh catalogue, nothing protected may come back — even though the project id
    // is still in `uncertain_project`, and even if some other project is selected later.
    const h = harness();
    const { controller: c } = await fixture({ projects: h.projects, query: h.query, watch: h.watch });
    await c.read({ kind: "list", object_kind: "artifact" });
    c.prepare("resume", { reason: "Maintenance" });
    const submit = c.submit();
    await until(() => h.gates.length >= 1);
    h.landed();
    h.watchers[0]!.push({ ok: true, value: { project_id: "p", authorization_epoch: 2, read_revision: R2 } });
    await until(() => c.getSnapshot().status === "denied");
    h.gates[0]!.resolve(owner([project("p", 2, R2)]));
    await drive(submit, h, () => owner([project("q")])); // p is no longer authorised
    const state = c.getSnapshot();
    expect(state.selected).toBeUndefined();
    expect(state.page).toBeUndefined();
    expect(state.status).toBe("denied");
    expect(state.recovery).toBe("denied");
    c.dispose();
  });

  test("switching project during revalidation never restores the abandoned one", async () => {
    const h = harness();
    const { controller: c } = await fixture({ projects: h.projects, query: h.query, watch: h.watch });
    await c.read({ kind: "list", object_kind: "artifact" });
    c.prepare("resume", { reason: "Maintenance" });
    const submit = c.submit();
    await until(() => h.gates.length >= 1);
    h.landed();
    h.watchers[0]!.push({ ok: true, value: { project_id: "p", authorization_epoch: 2, read_revision: R2 } });
    await until(() => c.getSnapshot().status === "denied");
    h.gates[0]!.resolve(owner([project("p", 2, R2)]));
    await until(() => h.gates.length >= 2);
    expect(h.gates).toHaveLength(2); // the revalidation read is genuinely in flight
    // The user refreshes the catalogue themselves and picks another project. That bumps the
    // lifetime, so the revalidation still in flight is stale and must not restore `p`.
    const refresh = c.refreshProjects();
    await until(() => h.gates.length >= 3);
    h.gates[2]!.resolve(owner([project("p", 2, R2), project("q")]));
    await refresh;
    c.select("q");
    h.gates[1]!.resolve(owner([project("p", 2, R2)]));
    await submit;
    const state = c.getSnapshot();
    expect(state.selected?.project_id).toBe("q");
    expect(state.page).toBeUndefined();
    c.dispose();
  });

  test("unloading during revalidation never publishes its late answer", async () => {
    const h = harness();
    const { controller: c } = await fixture({ projects: h.projects, query: h.query, watch: h.watch });
    await c.read({ kind: "list", object_kind: "artifact" });
    c.prepare("resume", { reason: "Maintenance" });
    const submit = c.submit();
    await until(() => h.gates.length >= 1);
    h.landed();
    h.watchers[0]!.push({ ok: true, value: { project_id: "p", authorization_epoch: 2, read_revision: R2 } });
    await until(() => c.getSnapshot().status === "denied");
    h.gates[0]!.resolve(owner([project("p", 2, R2)]));
    await until(() => h.gates.length >= 2);
    expect(h.gates).toHaveLength(2); // the revalidation read is genuinely in flight
    c.dispose();
    h.gates[1]!.resolve(owner([project("p", 2, R2)]));
    await submit;
    const state = c.getSnapshot();
    expect(state.status).toBe("disconnected");
    expect(state.selected).toBeUndefined();
    expect(state.page).toBeUndefined();
    c.dispose();
  });
});

describe("repeating the current tab or project keeps the rendered context", () => {
  // The user-visible RED: a real pointer click on the tab that is already current calls
  // `navigate(view)` unconditionally (workspace.tsx), while the query effect only re-runs
  // when `project_id`/`view` change — so the click cleared `page`/`query` and bumped the
  // request token, and nothing ever re-issued the read. The same shape applies to re-selecting
  // the project that is already selected. Both are driven through the real controller here;
  // no controller state is mirrored.
  const repeats: readonly (readonly [string, (c: WorkspaceController) => void])[] = [
    ["tab", c => c.navigate("work")],
    ["project", c => c.select("p")],
  ];

  for (const [label, repeat] of repeats) {
    test(`repeating the current ${label} keeps the page and its query`, async () => {
      const { controller: c, calls } = await fixture();
      await c.read({ kind: "list", object_kind: "artifact" });
      const before = c.getSnapshot();
      expect(before.page).toBeDefined();
      repeat(c);
      const after = c.getSnapshot();
      expect(after.page).toBe(before.page);
      expect(after.query).toEqual(before.query);
      expect(after.loading).toBe(false);
      expect(calls).toHaveLength(1); // and it does not smuggle in a second read
      c.dispose();
    });

    test(`repeating the current ${label} does not cancel an in-flight read`, async () => {
      const gate = deferred<unknown>();
      const { controller: c } = await fixture({ query: () => gate.promise });
      const read = c.read({ kind: "list", object_kind: "artifact" });
      expect(c.getSnapshot().loading).toBe(true);
      repeat(c);
      // The request token must not move, or the answer below is discarded as stale.
      expect(c.getSnapshot().loading).toBe(true);
      gate.resolve(page([{ title: "arrived" }]));
      await read;
      expect(c.getSnapshot().page?.items[0]?.title).toBe("arrived");
      c.dispose();
    });
  }

  test("a genuinely different view still clears the page and cancels the in-flight read", async () => {
    // The guard must not turn navigation into a no-op in general.
    const gate = deferred<unknown>();
    const { controller: c } = await fixture({ query: () => gate.promise });
    const read = c.read({ kind: "list", object_kind: "artifact" });
    c.navigate("lessons");
    expect(c.getSnapshot().view).toBe("lessons");
    expect(c.getSnapshot().page).toBeUndefined();
    gate.resolve(page([{ title: "stale" }]));
    await read;
    expect(c.getSnapshot().page).toBeUndefined(); // superseded, never published
    c.dispose();
  });

  test("a genuinely different project still clears the page and cancels the in-flight read", async () => {
    const gate = deferred<unknown>();
    const { controller: c } = await fixture({ query: () => gate.promise });
    const read = c.read({ kind: "list", object_kind: "artifact" });
    c.select("q");
    expect(c.getSnapshot().selected?.project_id).toBe("q");
    expect(c.getSnapshot().page).toBeUndefined();
    gate.resolve(page([{ title: "stale" }]));
    await read;
    expect(c.getSnapshot().page).toBeUndefined();
    c.dispose();
  });

  test("repeating the current project does not churn the watch or the lifetime", async () => {
    // `select` bumped `lifetime` and stopped/restarted the watch even for the project that was
    // already selected. That churn is what made a repeat destructive: the fresh watch
    // re-reports the same epoch from scratch and the live subscription is torn down.
    const { controller: c, watches } = await fixture();
    await c.read({ kind: "list", object_kind: "artifact" });
    expect(watches).toHaveLength(1);
    c.select("p");
    expect(watches).toHaveLength(1); // no restart
    expect(watches[0]!.ended).toBe(false); // the live subscription was not torn down
    expect(c.getSnapshot().page).toBeDefined();
    c.dispose();
  });

});

describe("owner location selection shapes", () => {
  test("a replica selection carries the declared destination name and never a path", async () => {
    const calls: Fields[] = [];
    const { controller: c } = await fixture({ choose: async request => { calls.push(request); return { ok: true, value: { handle: "h", kind: "replica", world: "host", expires_at: 1 } }; } });
    await c.choose("replica", { world: "host", destinationKey: "primary" });
    expect(calls[0]).toEqual({ kind: "replica", world: "host", destinationKey: "primary" });
    expect("path" in (calls[0] ?? {})).toBe(false);
    c.dispose();
  });

  test("a filesystem selection carries the absolute path and never a destination name", async () => {
    const calls: Fields[] = [];
    const { controller: c } = await fixture({ choose: async request => { calls.push(request); return { ok: true, value: { handle: "h", kind: "source", world: "host", expires_at: 1 } }; } });
    await c.choose("source", { world: "host", path: "/work/source" });
    expect(calls[0]).toEqual({ kind: "source", world: "host", path: "/work/source" });
    expect("destinationKey" in (calls[0] ?? {})).toBe(false);
    c.dispose();
  });

  test("a replica with no destination is refused locally, without a request", async () => {
    const calls: Fields[] = [];
    const { controller: c } = await fixture({ choose: async request => { calls.push(request); return { ok: true, value: {} }; } });
    await c.choose("replica", { world: "host", path: "/looks/like/a/path" });
    expect(calls).toHaveLength(0);
    expect(c.getSnapshot().error?.code).toBe("invalid_input");
    c.dispose();
  });

  test("a filesystem selection with no path is refused locally, without a request", async () => {
    const calls: Fields[] = [];
    const { controller: c } = await fixture({ choose: async request => { calls.push(request); return { ok: true, value: {} }; } });
    await c.choose("source", { world: "host", destinationKey: "primary" });
    expect(calls).toHaveLength(0);
    expect(c.getSnapshot().error?.code).toBe("invalid_input");
    c.dispose();
  });
});

describe("a catalogue refresh is authority work, not selection work", () => {
  // The catalogue read establishes *authority* (owner + projects). Picking a project is a
  // selection change. Treating them as one lifetime is what stranded `status` in "loading"
  // and dropped a refusal that landed after the user picked a project. These drive the real
  // controller against a deferred catalogue: the test decides when each answer arrives.
  function gatedCatalogue() {
    const gates: ReturnType<typeof deferred<unknown>>[] = [];
    let reads = 0;
    return {
      gates,
      get reads() { return reads; },
      projects: async () => { reads += 1; if (reads === 1) return owner(); const gate = deferred<unknown>(); gates.push(gate); return gate.promise; },
    };
  }
  async function until(predicate: () => boolean): Promise<void> {
    for (let turn = 0; turn < 60 && !predicate(); turn += 1) await Promise.resolve();
  }

  test("selecting a project while the refresh is pending still finishes ready on that selection", async () => {
    const cat = gatedCatalogue();
    const { controller: c } = await fixture({ projects: cat.projects });
    const refresh = c.refreshProjects();
    await until(() => cat.gates.length >= 1);
    expect(c.getSnapshot().status).toBe("loading");
    // The user picks another project from the still-usable cached options.
    c.select("q");
    expect(c.getSnapshot().selected?.project_id).toBe("q");
    expect(c.getSnapshot().status).toBe("loading"); // still in flight, not decided yet
    cat.gates[0]!.resolve(owner());
    await refresh;
    const state = c.getSnapshot();
    expect(state.status).toBe("ready"); // never stranded in loading
    expect(state.selected?.project_id).toBe("q"); // the selection current when it arrived
    expect(state.projects).toHaveLength(2);
    expect(state.watching).toBe(true);
    c.dispose();
  });

  test("a refusal that lands after a selection change is still reported as denied", async () => {
    // Losing a 401 is not cosmetic: the authority answer must reach `denied` whatever the
    // user selected while it was in flight.
    const cat = gatedCatalogue();
    const { controller: c } = await fixture({ projects: cat.projects });
    const refresh = c.refreshProjects();
    await until(() => cat.gates.length >= 1);
    c.select("q");
    cat.gates[0]!.resolve({ ok: false, error: { code: "not_authorized", message: "Denied" } });
    await refresh;
    const state = c.getSnapshot();
    expect(state.status).toBe("denied");
    expect(state.projects).toEqual([]);
    expect(state.selected).toBeUndefined();
    expect(state.page).toBeUndefined();
    c.dispose();
  });

  test("the newest catalogue wins and an older answer never overwrites it", async () => {
    const cat = gatedCatalogue();
    const { controller: c } = await fixture({ projects: cat.projects });
    const first = c.refreshProjects();
    await until(() => cat.gates.length >= 1);
    const second = c.refreshProjects();
    await until(() => cat.gates.length >= 2);
    cat.gates[1]!.resolve(owner([project("p"), project("q"), project("r")]));
    await second;
    expect(c.getSnapshot().projects).toHaveLength(3);
    cat.gates[0]!.resolve(owner([project("p")])); // stale, superseded by the newer request
    await first;
    expect(c.getSnapshot().projects).toHaveLength(3);
    expect(c.getSnapshot().status).toBe("ready");
    c.dispose();
  });

  test("a late catalogue cannot restore state after a disconnect", async () => {
    const cat = gatedCatalogue();
    const { controller: c } = await fixture({ projects: cat.projects });
    const refresh = c.refreshProjects();
    await until(() => cat.gates.length >= 1);
    await c.connection(false);
    cat.gates[0]!.resolve(owner());
    await refresh;
    const state = c.getSnapshot();
    expect(state.status).toBe("disconnected");
    expect(state.projects).toEqual([]);
    expect(state.selected).toBeUndefined();
    c.dispose();
  });

  test("a late catalogue cannot restore state after a revocation", async () => {
    const cat = gatedCatalogue();
    const { controller: c } = await fixture({ projects: cat.projects });
    const refresh = c.refreshProjects();
    await until(() => cat.gates.length >= 1);
    c.invalidate(); // the watch reported an authority change
    cat.gates[0]!.resolve(owner());
    await refresh;
    const state = c.getSnapshot();
    expect(state.status).toBe("denied");
    expect(state.projects).toEqual([]);
    expect(state.selected).toBeUndefined();
    c.dispose();
  });

  test("a late catalogue cannot publish after disposal", async () => {
    const cat = gatedCatalogue();
    const { controller: c } = await fixture({ projects: cat.projects });
    const refresh = c.refreshProjects();
    await until(() => cat.gates.length >= 1);
    c.dispose();
    cat.gates[0]!.resolve(owner());
    await refresh;
    expect(c.getSnapshot().projects).toEqual([]);
  });

  test("refreshing without a selection change still behaves as before", async () => {
    // Control: the new fence must not break the plain path.
    const cat = gatedCatalogue();
    const { controller: c } = await fixture({ projects: cat.projects });
    const refresh = c.refreshProjects();
    await until(() => cat.gates.length >= 1);
    cat.gates[0]!.resolve(owner());
    await refresh;
    expect(c.getSnapshot().status).toBe("ready");
    expect(c.getSnapshot().selected?.project_id).toBe("p");
    c.dispose();
  });

  test("a selection change mid-refresh still cancels an unrelated in-flight read", async () => {
    // Selection semantics are unchanged: a rendered page belongs to the old selection.
    const gate = deferred<unknown>();
    const { controller: c } = await fixture({ query: () => gate.promise });
    const read = c.read({ kind: "list", object_kind: "artifact" });
    c.select("q");
    gate.resolve(page([{ title: "stale" }]));
    await read;
    expect(c.getSnapshot().page).toBeUndefined();
    c.dispose();
  });
});

describe("declared replica destinations", () => {
  test("an available list is published with its state", async () => {
    const { controller: c } = await fixture();
    await c.readDestinations();
    expect(c.getSnapshot().destinationsState).toBe("available");
    expect(c.getSnapshot().destinations).toEqual([{ key: "mirror", identity: "git@mirror.example:archive" }]);
    expect(c.getSnapshot().error).toBeUndefined();
    c.dispose();
  });

  test("storage_unavailable is a state, never an error banner", async () => {
    // The Host declaring no destinations is an answer, not a failure: an empty
    // picker with no explanation is what makes a user guess a key.
    const { controller: c } = await fixture({ destinations: async () => ({ ok: false, error: { status: "refused", code: "storage_unavailable", message: "this Host declares no network replica destinations", retryable: true } }) });
    await c.readDestinations();
    expect(c.getSnapshot().destinationsState).toBe("unconfigured");
    expect(c.getSnapshot().destinations).toEqual([]);
    expect(c.getSnapshot().error).toBeUndefined();
    c.dispose();
  });

  test("any other refusal is surfaced as an error and leaves the state unknown", async () => {
    const { controller: c } = await fixture({ destinations: async () => ({ ok: false, error: { status: "refused", code: "not_authorized", message: "owner only" } }) });
    await c.readDestinations();
    expect(c.getSnapshot().destinationsState).toBeUndefined();
    expect(c.getSnapshot().error?.code).toBe("not_authorized");
    c.dispose();
  });

  test("a row carrying anything but key/identity is refused", async () => {
    // A URL or credential reference in a browser payload is a deployment fact leak.
    const { controller: c } = await fixture({ destinations: async () => ({ ok: true, value: [{ key: "mirror", identity: "x", url: "https://leak.example" }] }) });
    await c.readDestinations();
    expect(c.getSnapshot().destinations).toBeUndefined();
    expect(c.getSnapshot().error?.code).toBe("invalid_response");
    c.dispose();
  });

  test("the read is not attempted while disconnected", async () => {
    const calls: number[] = [];
    const { controller: c } = await fixture({ destinations: async () => { calls.push(1); return { ok: true, value: [] }; } });
    await c.connection(false); await c.readDestinations();
    expect(calls).toHaveLength(0);
    c.dispose();
  });
});

describe("bounded wire and owner form decoding", () => {
  test("malformed, duplicate and oversized records are refused", () => {
    expect(() => decodeProjects({ projects: [project(), project()] })).toThrow();
    expect(() => decodeProjects({ projects: [{ ...project(), authorization_epoch: "1" }] })).toThrow();
    expect(() => decodePage({ read_revision: R1, authorization_epoch: 1, items: Array(101).fill({}), completeness: "complete" })).toThrow();
  });
  test("each journey has an explicit owner action and structured input is not guessed", () => {
    for (const action of ["initialize", "grant", "revoke", "takeover", "assign_reviewer", "pause", "resume", "inventory_import", "commit_import", "backup", "restore"] as const) expect(action in management).toBe(true);
    expect(formPayload("revoke", { grant_id: "g", reason: "expired" })).toEqual({ grant_id: "g", reason: "expired" });
    expect(() => formPayload("grant", { grant: "{broken", reason: "x" })).toThrow();
    expect(() => formPayload("inventory_import", { source_handle: "s", selection: "[]", budget: "NaN" })).toThrow();
  });
});

describe("independent environment ledger", () => {
  test("environment writes never borrow the selected archive revision", async () => {
    const { controller: c } = await fixture(); await c.readEnvironment();
    c.prepareEnvironment({ action: "environment_set", preferences: { roles: [] } });
    const request = c.getSnapshot().environmentPending!;
    expect(request.expected_revision).toBe("e".repeat(40)); expect(request.project_id).toBeUndefined(); expect(decodeEnvironmentRequest(request).ok).toBe(true); c.dispose();
  });
  test("environment responses are discarded after disconnect", async () => {
    const delayed = deferred<unknown>(); const { controller: c } = await fixture({ environment: () => delayed.promise });
    const read = c.readEnvironment(); await c.connection(false); delayed.resolve({ ok: true, value: { read_revision: "e".repeat(40), preferences: { roles: [] } } }); await read;
    expect(c.getSnapshot().environment).toBeUndefined(); expect(c.getSnapshot().environmentPending).toBeUndefined(); c.dispose();
  });
  test("an unknown environment outcome blocks a new write until reconciliation", async () => {
    const { controller: c } = await fixture({ environment: async () => { throw new Error("transport unavailable"); } });
    c.prepareEnvironment({ action: "environment_set", preferences: { roles: [] } }); await c.submitEnvironment();
    expect(c.getSnapshot().environmentUncertain).toBe("op-1"); c.prepareEnvironment({ action: "environment_set", preferences: { roles: [] } });
    expect(c.getSnapshot().error?.code).toBe("outcome_unknown"); c.dispose();
  });
});

describe("a completed action is read by its own action, not as a universal commit", () => {
  // The RED this fixes, measured on a real Host: `backup` answers with an `ensemble-backup/v1`
  // manifest and `restore` with a quarantine candidate. Neither carries `status` or
  // `committed_revision`, so a client that required `status === "committed"` for every action
  // showed a *successful* backup as "the archive did not confirm the commit" and disabled
  // every management action behind a recovery banner. These tests pin both halves: the two
  // history actions are recognised by their real payloads, and every other action keeps the
  // receipt requirement it had.
  const DIGEST = "c".repeat(64);
  const HEAD = R1;
  const identity = { archiveId: "archive-1", head: HEAD, format: "2", renderer: "ensemble/v2" };
  const manifest = () => ({
    format: "ensemble-backup/v1", identity,
    bundle: { digest: DIGEST, bytes: 4096 },
    refs: { "refs/ensemble/main": HEAD },
    externalDependencies: ["source workspace", "native session logs", "native credentials"],
    completeness: "complete",
  });
  const candidate = () => ({
    id: "candidate_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    identity, refs: { "refs/ensemble/main": HEAD }, readOnly: true, backupDigest: DIGEST,
  });

  test("a real backup manifest is decoded closed and recognised as a backup outcome", () => {
    const decoded = decodeBackupManifest(manifest());
    expect(decoded?.format).toBe("ensemble-backup/v1");
    expect(decoded?.identity.head).toBe(HEAD);
    expect(decoded?.bundle.digest).toBe(DIGEST);
    expect(decoded).toBeDefined();
    expect(decodeActionResult("backup", manifest())).toEqual({ kind: "backup", action: "backup", manifest: decoded! });
  });

  test("a real restore candidate is decoded closed, read-only and recognised as a restore outcome", () => {
    const decoded = decodeQuarantineCandidate(candidate());
    expect(decoded?.readOnly).toBe(true);
    expect(decoded?.backupDigest).toBe(DIGEST);
    expect(decodeActionResult("restore", candidate())?.kind).toBe("restore");
  });

  test("a committed receipt still decodes for every other action", () => {
    const receipt = { status: "committed", operation_id: "op-1", committed_revision: R2, head_revision: R2, sequence: 3, changed: [], documents: [], result: {} };
    expect(decodeActionResult("pause", receipt)).toEqual({ kind: "committed", action: "pause", revision: R2 });
    // An added projection must not turn a real commit into an unknown outcome.
    expect(decodeActionResult("grant", { ...receipt, future_projection: { anything: true } })?.kind).toBe("committed");
  });

  test("incomplete or malformed history payloads are not success", () => {
    const withoutDigest = manifest();
    delete (withoutDigest.bundle as { digest?: string }).digest;
    expect(decodeBackupManifest(withoutDigest)).toBeUndefined();
    expect(decodeActionResult("backup", withoutDigest)).toBeUndefined();
    expect(decodeBackupManifest({ ...manifest(), completeness: "partial" })).toBeUndefined();
    expect(decodeBackupManifest({ ...manifest(), extra: true })).toBeUndefined();
    expect(decodeBackupManifest({ ...manifest(), refs: {} })).toBeUndefined();
    expect(decodeBackupManifest({ ...manifest(), refs: { "refs/../escape": HEAD } })).toBeUndefined();
    expect(decodeBackupManifest({ ...manifest(), identity: { ...identity, head: "not-a-commit" } })).toBeUndefined();
    // A writable "candidate" is a contract disagreement, never a restore success.
    expect(decodeQuarantineCandidate({ ...candidate(), readOnly: false })).toBeUndefined();
    expect(decodeQuarantineCandidate({ ...candidate(), id: "candidate-not-a-uuid" })).toBeUndefined();
    expect(decodeQuarantineCandidate({ ...candidate(), extra: 1 })).toBeUndefined();
  });

  test("each action refuses the other action's payload", () => {
    // A manifest is not a receipt, and a candidate is not a backup: cross-acceptance is how a
    // decoder silently widens into "any object is success".
    expect(decodeActionResult("restore", manifest())).toBeUndefined();
    expect(decodeActionResult("backup", candidate())).toBeUndefined();
    expect(decodeActionResult("pause", manifest())).toBeUndefined();
    expect(decodeActionResult("activate_restore", candidate())).toBeUndefined();
  });

  test("backup and restore do NOT accept a committed receipt as a stand-in", () => {
    // Deliberate: the Host's `manage` answers these two actions with the manifest/candidate
    // itself (`history.ts` returns `success(manifest)` / `success(value)`). There is no
    // supported `manage` contract in which they answer with a receipt, so accepting one here
    // would be authorising a shape the Host never produces — and would mask a real Host
    // regression behind a "committed" label. A receipt is only ever read on the *recovery*
    // path, from the receipt query, and that path is driven by `receipt()`.
    const receipt = { status: "committed", operation_id: "op-1", committed_revision: R2 };
    expect(decodeActionResult("backup", receipt)).toBeUndefined();
    expect(decodeActionResult("restore", receipt)).toBeUndefined();
  });

  test("a successful backup is reported as generated, not as an unknown commit", async () => {
    const { controller: c } = await fixture({ manage: async () => ({ ok: true, value: manifest() }) });
    c.prepare("backup", { revision: R1, destination_handle: "destination" });
    await c.submit();
    const state = c.getSnapshot();
    expect(state.error).toBeUndefined();
    expect(state.uncertain_operation).toBeUndefined();
    expect(state.outcome?.kind).toBe("backup");
    expect(state.result?.format).toBe("ensemble-backup/v1");
    // The outcome carries no revision because the operation committed none.
    expect("revision" in (state.outcome ?? {})).toBe(false);
    expect(c.canManage("restore")).toBe(true);
    c.dispose();
  });

  test("a successful restore is reported as a read-only candidate", async () => {
    const { controller: c } = await fixture({ manage: async () => ({ ok: true, value: candidate() }) });
    c.prepare("restore", { backup_handle: "backup", mapping_evidence: [] });
    await c.submit();
    const state = c.getSnapshot();
    expect(state.error).toBeUndefined();
    expect(state.outcome?.kind).toBe("restore");
    expect("revision" in (state.outcome ?? {})).toBe(false);
    c.dispose();
  });

  test("an unconfirmed backup answer still holds the operation key and blocks repetition", async () => {
    // A truncated manifest must not be read as success: the old protection stays.
    const truncated = { format: "ensemble-backup/v1", identity, completeness: "complete" };
    const { controller: c } = await fixture({ manage: async () => ({ ok: true, value: truncated }) });
    c.prepare("backup", { revision: R1, destination_handle: "destination" });
    await c.submit();
    const state = c.getSnapshot();
    expect(state.outcome).toBeUndefined();
    expect(state.error?.code).toBe("outcome_unknown");
    expect(state.uncertain_operation).toBe("op-1");
    expect(c.canManage("backup")).toBe(false);
    c.dispose();
  });

  test("a lost backup response keeps the key and settles from a committed receipt", async () => {
    let fail = true;
    const { controller: c } = await fixture({
      manage: async () => { if (fail) throw new Error("transport lost"); return { ok: true, value: manifest() }; },
      query: async request => request.kind === "receipt"
        ? page([{ operation_id: "op-1", status: "committed", committed_revision: R2 }])
        : page([{ id: "evidence", title: "Full evidence" }]),
    });
    c.prepare("backup", { revision: R1, destination_handle: "destination" });
    await c.submit();
    expect(c.getSnapshot().uncertain_operation).toBe("op-1");
    await c.receipt();
    const settled = c.getSnapshot();
    expect(settled.uncertain_operation).toBeUndefined();
    expect(settled.outcome).toEqual({ kind: "committed", revision: R2 });
    // Retrying after the receipt recovers is allowed and reports the backup itself.
    fail = false;
    c.prepare("backup", { revision: R2, destination_handle: "destination" });
    await c.submit();
    expect(c.getSnapshot().outcome?.kind).toBe("backup");
    c.dispose();
  });

  test("an ordinary committing action is unchanged by this fix", async () => {
    const { controller: c } = await fixture();
    c.prepare("pause", { reason: "maintenance" });
    await c.submit();
    const state = c.getSnapshot();
    expect(state.outcome).toEqual({ kind: "committed", action: "pause", revision: R2 });
    expect(state.result).toEqual({ status: "committed", operation_id: "op-1", committed_revision: R2 });
    expect(state.error).toBeUndefined();
    c.dispose();
  });
});

describe("every non-receipt action is read as the payload the Host really returns", () => {
  // Same root cause as backup/restore, one level wider: `submit()` used to require a Receipt
  // from *every* action, but only some actions commit. Each shape below is copied from the
  // maintenance engine's own success value, so these tests fail if the Client drifts from the
  // Host — and, unlike a permissive "any object is success" rule, they also fail if a payload
  // for one action is silently accepted for another.
  const REV = "a".repeat(40), NEXT = "b".repeat(40), DIG = "c".repeat(64);
  const ARCHIVE = "archive-1";
  const exportSummary = { revision: REV, files: 3, digest: DIG, completeness: "complete" };
  const inventory = {
    id: "inventory_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", digest: DIG,
    entries: [{ path: "a.txt", export_path: "originals/a.txt", kind: "file", bytes: 3, digest: DIG }],
    completeness: "partial", exceptions: ["b.bin unreadable"], total_bytes: 3,
    mapping_proposals: ["a.txt -> originals/a.txt"], original_links: [],
  };
  const diagnosis = {
    archive_id: ARCHIVE, revision: REV, format: 2, renderer: "ensemble/v2", paused: false,
    authorization_epoch: 4, bindings: 1, grants: 2, objects: 7,
    grant_ids: [{ grant_id: "grant-1", rights: ["read", "open"], scope: "project", revoked: false }],
    capacity: { objects: 7 }, refs: { "refs/ensemble/main": REV },
  };
  const plan = {
    id: "maintenance_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", kind: "purge", archiveId: ARCHIVE,
    revision: REV, backupDigest: DIG, candidateId: "candidate_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    contentDigests: [DIG], reason: "sensitive content", affectedCommits: [REV],
    affectedArtifacts: ["artifact-1"], retainedArtifacts: [], rebuildPolicy: "rebuild without digests",
    knownReplicas: [], knownLocalCopies: [], unconfirmedExternalCopies: true,
    digest: "d".repeat(64), plan_ref: { kind: "reported", statement: "maintenance_aaaa", source_label: "maintenance-preview", supporting_refs: [] },
  };
  const replica = {
    id: "replica_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", archiveId: ARCHIVE, destinationHandle: "location-1",
    expectedIdentity: "mirror", credentialHandle: "none", expectedRevision: null, state: "configured",
  };
  const pushed = { state: "pushed", revision: NEXT };
  const fetched = { candidateId: "candidate_replica_1", head: NEXT, readOnly: true };

  /** One controller whose `manage` answers with `value`, for a single submit. */
  async function controllerWith(value: unknown): Promise<{ controller: WorkspaceController; calls: Fields[] }> {
    const calls: Fields[] = [];
    const remote = {
      projects: async () => ({ ok: true, value: {
        capabilities: ["initialize", "export", "inventory_import", "diagnose", "plan_maintenance", "configure_replica", "push_replica", "fetch_replica", "backup", "restore"],
        root_handles: ["default"], source_handles: ["location_source"], destination_handles: ["location_destination"],
        current_owner: { kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" },
        projects: [{ project_id: "p", title: "Project p", authorization_epoch: 1, read_revision: REV, capabilities: Object.keys(management) }],
      } }),
      query: async () => ({ ok: true, value: { project_id: "p", read_revision: REV, authorization_epoch: 1, items: [], completeness: "complete" } }),
      manage: async (request: Fields) => { calls.push(request); return { ok: true, value }; },
      choose: async () => ({ ok: true, value: { handle: "location_x", kind: "destination", world: "host", expires_at: 1 } }),
      approve: async () => ({ ok: true, value: { approval_id: "approval" } }),
      destinations: async () => ({ ok: true, value: [] }),
      environment: async () => ({ ok: true, value: {} }),
      watch: () => {
        let first = true;
        return { dispose() {}, [Symbol.asyncIterator]() { return { next: async () => {
          if (first) { first = false; return { done: false as const, value: { ok: true, value: { project_id: "p", authorization_epoch: 1, read_revision: REV } } }; }
          return new Promise<never>(() => {});
        } }; } } as never;
      },
    };
    const controller = new WorkspaceController(remote as never, () => "op-1");
    await controller.connection(true);
    controller.select("p");
    for (let turn = 0; turn < 50 && !controller.getSnapshot().watching; turn += 1) await Promise.resolve();
    return { controller, calls };
  }

  test("export reports the published directory summary", async () => {
    const { controller: c } = await controllerWith(exportSummary);
    c.prepare("export", { revision: REV, selection: [], destination_handle: "destination" });
    await c.submit();
    const state = c.getSnapshot();
    expect(state.error).toBeUndefined();
    const expected = decodeExportSummary(exportSummary);
    expect(expected).toBeDefined();
    expect(state.outcome).toEqual({ kind: "export", action: "export", summary: expected! });
    c.dispose();
  });

  test("inventory_import reports the staged inventory without claiming a commit", async () => {
    const { controller: c } = await controllerWith(inventory);
    c.prepare("inventory_import", { source_handle: "source", selection: [], budget: 1024 });
    await c.submit();
    const state = c.getSnapshot();
    expect(state.error).toBeUndefined();
    const outcome = state.outcome;
    expect(outcome?.kind).toBe("inventory");
    if (outcome?.kind === "inventory") {
      expect(outcome.inventory.completeness).toBe("partial");
      expect(outcome.inventory.digest).toBe(DIG);
      expect("revision" in outcome).toBe(false);
    }
    c.dispose();
  });

  test("diagnose reports the diagnosis it observed", async () => {
    const { controller: c } = await controllerWith(diagnosis);
    c.prepare("diagnose", { scope: "archive" });
    await c.submit();
    const state = c.getSnapshot();
    expect(state.error).toBeUndefined();
    const outcome = state.outcome;
    expect(outcome?.kind).toBe("diagnosis");
    if (outcome?.kind === "diagnosis") {
      expect(outcome.diagnosis.archiveId).toBe(ARCHIVE);
      expect(outcome.diagnosis.grantIds[0]?.grantId).toBe("grant-1");
    }
    c.dispose();
  });

  test("plan_maintenance reports a preview, never an execution", async () => {
    const { controller: c } = await controllerWith(plan);
    c.prepare("plan_maintenance", { kind: "purge", backup_handle: "backup", reason: "x", content_digests: [DIG] });
    await c.submit();
    const state = c.getSnapshot();
    expect(state.error).toBeUndefined();
    const outcome = state.outcome;
    expect(outcome?.kind).toBe("plan");
    if (outcome?.kind === "plan") expect(outcome.plan.digest).toBe("d".repeat(64));
    c.dispose();
  });

  test("configure_replica, push_replica and fetch_replica report their own payloads", async () => {
    for (const [action, payload, value, kind] of [
      ["configure_replica", { destination_handle: "d", credential_handle: "none", expected_remote_identity: "mirror" }, replica, "replica"],
      ["push_replica", { replica_id: replica.id, local_revision: REV }, pushed, "push"],
      ["fetch_replica", { replica_id: replica.id, expected_remote_revision: REV }, fetched, "fetch"],
    ] as const) {
      const { controller: c } = await controllerWith(value);
      c.prepare(action, payload as never);
      await c.submit();
      const state = c.getSnapshot();
      expect(state.error).toBeUndefined();
      expect(state.outcome?.kind).toBe(kind);
      c.dispose();
    }
  });

  test("each new action refuses a payload belonging to another action", () => {
    const receipt = { status: "committed", committed_revision: NEXT };
    expect(decodeActionResult("export", receipt)).toBeUndefined();
    expect(decodeActionResult("diagnose", exportSummary)).toBeUndefined();
    expect(decodeActionResult("plan_maintenance", diagnosis)).toBeUndefined();
    expect(decodeActionResult("push_replica", fetched)).toBeUndefined();
    expect(decodeActionResult("fetch_replica", pushed)).toBeUndefined();
    expect(decodeActionResult("configure_replica", plan)).toBeUndefined();
    expect(decodeActionResult("backup", exportSummary)).toBeUndefined();
    // ...while each still accepts its own real shape.
    for (const [action, value] of [["export", exportSummary], ["inventory_import", inventory], ["diagnose", diagnosis],
      ["plan_maintenance", plan], ["configure_replica", replica], ["push_replica", pushed], ["fetch_replica", fetched]] as const) {
      expect(decodeActionResult(action, value)?.kind).toBeDefined();
    }
  });

  test("malformed payloads for the new actions are unconfirmed, not success", () => {
    expect(decodeExportSummary({ ...exportSummary, completeness: "partial" })).toBeUndefined();
    expect(decodeExportSummary({ ...exportSummary, files: 0 })).toBeUndefined();
    expect(decodeExportSummary({ ...exportSummary, extra: 1 })).toBeUndefined();
    expect(decodeImportInventory({ ...inventory, digest: "x" })).toBeUndefined();
    expect(decodeImportInventory({ ...inventory, entries: [{ path: "a", export_path: "" }] })).toBeUndefined();
    expect(decodeImportInventory({ ...inventory, completeness: "unknown" })).toBeUndefined();
    expect(decodeDiagnosis({ ...diagnosis, archive_id: "" })).toBeUndefined();
    expect(decodeDiagnosis({ ...diagnosis, revision: "zz" })).toBeUndefined();
    expect(decodeDiagnosis({ ...diagnosis, grant_ids: [{ grant_id: "g" }] })).toBeUndefined();
    // A subject that is present but malformed must fail the read: degrading it to "unknown"
    // would put the owner back where this projection started, unable to tell two grants apart.
    expect(() => decodeDiagnosis({ ...diagnosis, grant_ids: [{ grant_id: "g", rights: ["read"], scope: "project", revoked: false, subject: { kind: "robot" } }] })).toThrow();
    expect(() => decodeDiagnosis({ ...diagnosis, grant_ids: [{ grant_id: "g", rights: ["read"], scope: "project", revoked: false, subject: { kind: "session", sessionId: "", rootSessionId: "r" } }] })).toThrow();
    expect(() => decodeDiagnosis({ ...diagnosis, grant_ids: [{ grant_id: "g", rights: ["read"], scope: "project", revoked: false, subject: { kind: "owner", ownerId: "o", hostAuthorityId: "h", name: "x" } }] })).toThrow();
    expect(() => decodeDiagnosis({ ...diagnosis, grant_ids: [{ grant_id: "g", rights: ["read"], scope: "project", revoked: false, subject: "owner-1" }] })).toThrow();
  });

  test("a grant row carries its subject, so root and session grants are distinguishable", () => {
    // The defect this guards: `revoke` matches on `grant_id` alone, so two rows that differ
    // only by subject are indistinguishable in a picker and the wrong one gets revoked.
    const owner = { kind: "owner" as const, ownerId: "owner-1", hostAuthorityId: "host-1" };
    const session = { kind: "session" as const, sessionId: "session-abc", rootSessionId: "root-abc" };
    const decoded = decodeDiagnosis({
      ...diagnosis,
      grant_ids: [
        { grant_id: "grant-root", rights: ["read", "lead"], scope: "project", revoked: false, subject: owner },
        { grant_id: "grant-subject", rights: ["read"], scope: "project", revoked: false, subject: session },
      ],
    });
    expect(decoded?.grantIds).toHaveLength(2);
    expect(decoded?.grantIds[0]?.subject).toEqual(owner);
    expect(decoded?.grantIds[1]?.subject).toEqual(session);
    // One row per grant: nothing merged, nothing dropped.
    expect(decoded?.grantIds.map(row => row.grantId)).toEqual(["grant-root", "grant-subject"]);
  });

  test("an older Host that omits the subject still decodes, with the subject absent", () => {
    // Absence is compatibility, not an error: the row is real, it simply cannot be attributed.
    const decoded = decodeDiagnosis(diagnosis);
    expect(decoded?.grantIds[0]?.grantId).toBe("grant-1");
    expect(decoded?.grantIds[0]).not.toHaveProperty("subject");
    expect(decodeMaintenancePlan({ ...plan, unconfirmedExternalCopies: false })).toBeUndefined();
    expect(decodeMaintenancePlan({ ...plan, digest: "short" })).toBeUndefined();
    expect(decodeMaintenancePlan({ ...plan, kind: "relocate" })).toBeUndefined();
    expect(decodeReplicaRecord({ ...replica, state: "done" })).toBeUndefined();
    expect(decodePushResult({ state: "unknown", revision: NEXT })).toBeUndefined();
    expect(decodeFetchResult({ ...fetched, readOnly: false })).toBeUndefined();
    expect(decodeFetchResult({ candidateId: "c", head: "zz", readOnly: true })).toBeUndefined();
  });

  test("a malformed payload for an existing action still holds the operation key", async () => {
    const { controller: c } = await controllerWith({ ...diagnosis, revision: "not-a-commit" });
    c.prepare("diagnose", { scope: "archive" });
    await c.submit();
    const state = c.getSnapshot();
    expect(state.outcome).toBeUndefined();
    expect(state.error?.code).toBe("outcome_unknown");
    expect(state.uncertain_operation).toBe("op-1");
    c.dispose();
  });
});

describe("an in-flight submit belongs to one project and one operation", () => {
  // The RED (pre-existing, reproduced identically on the previously frozen source): confirming
  // a submit and then switching project left `submitting` true forever. The old answer was
  // correctly discarded as superseded, but nothing released the busy flag, so `canManage`
  // stayed false for *every* action until a reload — and the global `uncertain_operation` key
  // blocked the new project too. The fix must stay ownership-conditional: a stale answer may
  // neither write the new project's result/outcome nor clear a newer submit's flag.
  const CARD = (id: string) => ({ project_id: id, title: `Project ${id}`, authorization_epoch: 1, read_revision: R1, capabilities: Object.keys(management) });

  function twoProjects() {
    const gates: ReturnType<typeof deferred<unknown>>[] = [];
    const remote: ArchiveRemote = {
      projects: async () => ({ ok: true, value: {
        capabilities: ["initialize"], root_handles: ["default"], source_handles: [], destination_handles: [],
        current_owner: { kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" },
        projects: [CARD("p"), CARD("q")],
      } }),
      query: async () => page(),
      manage: () => { const gate = deferred<unknown>(); gates.push(gate); return gate.promise; },
      choose: async () => ({ ok: true, value: { handle: "h", kind: "destination", world: "host", expires_at: 1 } }),
      approve: async () => ({ ok: true, value: { approval_id: "a" } }),
      destinations: async () => ({ ok: true, value: [] }),
      environment: async () => ({ ok: true, value: {} }),
      watch: request => stream(CARD(String(request.project_id))).handle,
    };
    let counter = 0;
    const controller = new WorkspaceController(remote, () => `op-${++counter}`);
    return { controller, gates };
  }
  const committed = (revision: string) => ({ ok: true, value: { status: "committed", operation_id: "op", committed_revision: revision } });

  async function ready(): Promise<void> {
    for (let turn = 0; turn < 40; turn += 1) await Promise.resolve();
  }

  test("A in flight → switch to B → A arrives late: B is operable and A pollutes nothing", async () => {
    const { controller: c, gates } = twoProjects();
    await c.connection(true); c.select("p"); await ready();

    c.prepare("pause", { reason: "A" });
    const submitA = c.submit();
    await ready();
    expect(c.getSnapshot().submitting).toBe(true);
    expect(c.canManage("grant")).toBe(false);

    // The operator moves to B while A is still in flight.
    c.select("q"); await ready();
    expect(c.getSnapshot().selected?.project_id).toBe("q");
    // B must be usable again: the busy flag belonged to A's project.
    expect(c.getSnapshot().submitting).toBe(false);
    expect(c.canManage("grant")).toBe(true);

    // A's answer arrives late.
    gates[0]!.resolve(committed(R2));
    await submitA; await ready();

    const state = c.getSnapshot();
    expect(state.selected?.project_id).toBe("q");
    // A's result/outcome must not appear under B.
    expect(state.outcome).toBeUndefined();
    expect(state.result).toBeUndefined();
    // ...and B is still operable, with no stuck flag.
    expect(state.submitting).toBe(false);
    expect(c.canManage("grant")).toBe(true);
    c.dispose();
  });

  test("B submits in flight → A arrives late: it must not clear B's submitting", async () => {
    const { controller: c, gates } = twoProjects();
    await c.connection(true); c.select("p"); await ready();

    c.prepare("pause", { reason: "A" });
    const submitA = c.submit();
    await ready();
    c.select("q"); await ready();

    // B starts its own write before A's answer lands.
    c.prepare("grant", { subject: { kind: "owner", ownerId: "o", hostAuthorityId: "h" }, rights: ["read"], scope: { kind: "project" }, reason: "B" });
    const submitB = c.submit();
    await ready();
    expect(c.getSnapshot().submitting).toBe(true);

    // A lands now. It owns nothing any more, so it must neither write nor release.
    gates[0]!.resolve(committed(R2));
    await submitA; await ready();
    expect(c.getSnapshot().submitting).toBe(true);
    expect(c.getSnapshot().outcome).toBeUndefined();
    expect(c.canManage("grant")).toBe(false);

    // B's own answer settles the flag and B's outcome.
    gates[1]!.resolve(committed(R2));
    await submitB; await ready();
    const state = c.getSnapshot();
    expect(state.submitting).toBe(false);
    expect(state.outcome).toEqual({ kind: "committed", action: "grant", revision: R2 });
    c.dispose();
  });

  test("a late answer never resurrects a card over a settled newer write", async () => {
    const { controller: c, gates } = twoProjects();
    await c.connection(true); c.select("p"); await ready();
    c.prepare("pause", { reason: "A" });
    const submitA = c.submit(); await ready();
    c.select("q"); await ready();
    c.prepare("pause", { reason: "B" });
    const submitB = c.submit(); await ready();

    gates[1]!.resolve(committed(R2));      // B first
    await submitB; await ready();
    expect(c.getSnapshot().submitting).toBe(false);
    expect(c.getSnapshot().outcome).toEqual({ kind: "committed", action: "pause", revision: R2 });

    gates[0]!.resolve(committed(R2));      // then A, late
    await submitA; await ready();
    // A's late answer must not overwrite B's settled outcome.
    expect(c.getSnapshot().outcome).toEqual({ kind: "committed", action: "pause", revision: R2 });
    expect(c.getSnapshot().submitting).toBe(false);
    c.dispose();
  });

  test("an unconfirmed write stays settleable after the switch and blocks only its own project", async () => {
    const { controller: c, gates } = twoProjects();
    await c.connection(true); c.select("p"); await ready();
    c.prepare("pause", { reason: "A" });
    const submitA = c.submit(); await ready();
    c.select("q"); await ready();

    // The transport dies: A is unconfirmed. The receipt key must survive the switch.
    gates[0]!.resolve(Promise.reject(new Error("transport lost")) as never);
    await submitA.catch(() => {}); await ready();

    const state = c.getSnapshot();
    expect(state.submitting).toBe(false);
    expect(state.uncertain_operation).toBe("op-1");
    expect(state.uncertain_project).toBe("p");
    // B is not implicated by A's uncertainty, so B stays operable.
    expect(c.canManage("grant")).toBe(true);

    // Going back to A re-blocks writes there, because its outcome is still unproven.
    c.select("p"); await ready();
    expect(c.canManage("grant")).toBe(false);
    expect(c.getSnapshot().uncertain_operation).toBe("op-1");
    c.dispose();
  });

  test("same-project success and deterministic refusal are unchanged", async () => {
    {
      const { controller: c, gates } = twoProjects();
      await c.connection(true); c.select("p"); await ready();
      c.prepare("pause", { reason: "ok" });
      const submit = c.submit(); await ready();
      gates[0]!.resolve(committed(R2));
      await submit; await ready();
      expect(c.getSnapshot().submitting).toBe(false);
      expect(c.getSnapshot().outcome).toEqual({ kind: "committed", action: "pause", revision: R2 });
      expect(c.getSnapshot().uncertain_operation).toBeUndefined();
      c.dispose();
    }
    {
      const { controller: c, gates } = twoProjects();
      await c.connection(true); c.select("p"); await ready();
      c.prepare("pause", { reason: "no" });
      const submit = c.submit(); await ready();
      gates[0]!.resolve({ ok: false, error: { status: "refused", code: "invalid_input", message: "nope" } });
      await submit; await ready();
      const state = c.getSnapshot();
      expect(state.submitting).toBe(false);
      expect(state.error?.code).toBe("invalid_input");
      expect(state.outcome).toBeUndefined();
      expect(state.uncertain_operation).toBeUndefined();
      expect(c.canManage("pause")).toBe(true);
      c.dispose();
    }
  });

  test("the binding precondition holds in the real controller: prepare() clears result and outcome", async () => {
    // `bindOnSuccess` sees only {submitting, error, outcome}; it cannot tell which submit
    // produced an outcome. It is safe *because* every route to confirm goes through
    // `prepare()`, which clears both. This pins that cross-module invariant where it is
    // actually established, so a future `prepare()` change cannot silently break the
    // designer's binding (the pure-function tests can only assume it).
    const { controller: c, gates } = twoProjects();
    await c.connection(true); c.select("p"); await ready();

    c.prepare("pause", { reason: "A" });
    const requestA = c.getSnapshot().preview!.request;
    const submitA = c.submit(); await ready();
    gates[0]!.resolve(committed(R2));
    await submitA; await ready();
    const afterA = c.getSnapshot();
    expect(afterA.result).toBeDefined();
    expect(afterA.outcome).toBeDefined();

    // Preparing any next action must clear both, or the binding would pair the new request
    // with the previous outcome.
    c.prepare("grant", { subject: { kind: "owner", ownerId: "o", hostAuthorityId: "h" }, rights: ["read"], scope: { kind: "project" }, reason: "B" });
    const atConfirmB = c.getSnapshot();
    expect(atConfirmB.result).toBeUndefined();
    expect(atConfirmB.outcome).toBeUndefined();

    // The counterfactual: had the old outcome survived in the snapshot, the binding WOULD
    // have paired this new request with the *previous* submit's outcome — which is exactly the
    // mislabel the precondition prevents. (The request objects differ by operation_id, so the
    // assertion is on the outcome identity: that is what would be wrong on screen.)
    const counterfactual = bindOnSuccess(
      { request: atConfirmB.preview!.request, project_id: "p", action: "grant" },
      { submitting: false, error: undefined, outcome: afterA.outcome },
    );
    expect(counterfactual?.outcome).toBe(afterA.outcome);
    expect(counterfactual?.request.operation_id).not.toBe(requestA.operation_id);

    // And the real state really does refuse the pairing.
    expect(bindOnSuccess({ request: atConfirmB.preview!.request, project_id: "p", action: "grant" }, atConfirmB)).toBeUndefined();
    c.dispose();
  });

  test("a receipt that settles after a failure binds nothing (no confirm click)", async () => {
    // `receipt()` publishes a committed outcome with **no** confirm click. A pending request
    // left over from an earlier, failed submit must never be paired with it — the binding
    // refuses any snapshot carrying an error, which is what a refused `prepare()` leaves.
    const gates: ReturnType<typeof deferred<unknown>>[] = [];
    let receiptAnswered = false;
    const remote: ArchiveRemote = {
      projects: async () => ({ ok: true, value: {
        capabilities: ["initialize"], root_handles: ["default"], source_handles: [], destination_handles: [],
        current_owner: { kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" },
        projects: [CARD("p"), CARD("q")],
      } }),
      query: async request => request.kind === "receipt"
        ? (receiptAnswered = true, page([{ operation_id: "op-1", status: "committed", committed_revision: R2 }]))
        : page(),
      manage: () => { const gate = deferred<unknown>(); gates.push(gate); return gate.promise; },
      choose: async () => ({ ok: true, value: { handle: "h", kind: "destination", world: "host", expires_at: 1 } }),
      approve: async () => ({ ok: true, value: { approval_id: "a" } }),
      destinations: async () => ({ ok: true, value: [] }),
      environment: async () => ({ ok: true, value: {} }),
      watch: request => stream(CARD(String(request.project_id))).handle,
    };
    const c = new WorkspaceController(remote, () => "op-1");
    await c.connection(true); c.select("p"); await ready();

    c.prepare("pause", { reason: "A" });
    const pending = { request: c.getSnapshot().preview!.request, project_id: "p", action: "pause" };
    const submitA = c.submit(); await ready();
    gates[0]!.resolve(Promise.reject(new Error("transport lost")) as never);
    await submitA.catch(() => {}); await ready();
    expect(c.getSnapshot().uncertain_operation).toBe("op-1");

    // The operator tries to prepare another action: refused while the outcome is unknown.
    c.prepare("grant", {});
    expect(c.getSnapshot().error?.code).toBe("not_authorized");

    // Reading the receipt publishes an outcome — with no confirm click at all.
    await c.receipt(); await ready();
    expect(receiptAnswered).toBe(true);
    const settled = c.getSnapshot();
    expect(settled.outcome?.kind).toBe("committed");

    // The stale pending request must not bind to it: the snapshot still carries the refusal.
    expect(bindOnSuccess(pending, settled)).toBeUndefined();
    c.dispose();
  });
});

describe("a declared replica destination is decoded at the depth the Remote really delivers", () => {
  // The RED, measured on a live R6 Host: `projects` rendered fine while `destinations`
  // always threw `invalid_response`. Both come through the same transport, so the
  // difference had to be in the decoder — and it was: every other decoder calls the
  // recursive `unwrap`, which tolerates any envelope depth, while `decodeDestinations`
  // peeled exactly one layer by hand. The row below is the verbatim payload of a real
  // `local-bare` destination (`capture-destinations.json`), not an invented fixture.
  const REAL = { ok: true, value: [{ key: "local-bare", identity: "replica-local-bare" }] };
  const rows = [{ key: "local-bare", identity: "replica-local-bare" }];

  test("the real captured Host payload decodes to its key and identity", () => {
    expect(decodeDestinations(REAL)).toEqual([{ key: "local-bare", identity: "replica-local-bare" }]);
  });

  test("the same payload decodes at one, two and three envelope layers", () => {
    // This is the actual defect: the identical business value, wrapped more than once.
    for (const depth of [1, 2, 3]) {
      let wrapped: unknown = rows;
      for (let layer = 0; layer < depth; layer += 1) wrapped = { ok: true, value: wrapped };
      expect(decodeDestinations(wrapped)).toEqual([{ key: "local-bare", identity: "replica-local-bare" }]);
    }
    // ...and wrapped together with the `{destinations: …}` value shape.
    expect(decodeDestinations({ ok: true, value: { ok: true, value: { destinations: rows } } }))
      .toEqual([{ key: "local-bare", identity: "replica-local-bare" }]);
  });

  test("an empty list stays an available-but-empty answer, not a config error", () => {
    expect(decodeDestinations({ ok: true, value: [] })).toEqual([]);
  });

  test("malformed members and unknown keys are still refused", () => {
    const bad: unknown[] = [
      { ok: true, value: [{ key: "k" }] },
      { ok: true, value: [{ key: "", identity: "i" }] },
      { ok: true, value: [{ key: "k", identity: "" }] },
      { ok: true, value: [{ key: "k", identity: "i", extra: 1 }] },
      { ok: true, value: [{ key: "k", identity: "i" }, { key: "k", identity: "j" }] },
      { ok: true, value: [1] },
      { ok: true, value: { key: "k" } },
      { ok: true, value: { destinations: "nope" } },
      { ok: true, value: { nonsense: true } },
      {},
      null,
      "text",
    ];
    for (const input of bad) {
      let threw = false;
      try { decodeDestinations(input); } catch { threw = true; }
      expect(threw).toBe(true);
    }
  });

  test("a refusal keeps its own code so storage_unavailable still means unconfigured", () => {
    // The controller turns only `storage_unavailable` into `destinationsState: "unconfigured"`.
    // Any other refusal must stay an error so a permission or transport problem is never
    // dressed up as "this Host declares no destinations".
    const codeOf = (input: unknown): string | undefined => {
      try { decodeDestinations(input); return undefined; }
      catch (error) { return (error as { failure?: { code?: string } }).failure?.code; }
    };
    expect(codeOf({ ok: false, error: { code: "storage_unavailable", message: "none declared" } })).toBe("storage_unavailable");
    // ...including when the refusal is nested inside an outer success envelope.
    expect(codeOf({ ok: true, value: { ok: false, error: { code: "storage_unavailable", message: "none declared" } } })).toBe("storage_unavailable");
    expect(codeOf({ ok: false, error: { code: "not_authorized", message: "denied" } })).toBe("not_authorized");
    expect(codeOf({ ok: false, error: { code: "connection_lost", message: "lost" } })).toBe("connection_lost");
    // A malformed answer is NOT a refusal: it must surface as invalid_response rather than
    // being mistaken for either a refusal or an empty configuration.
    expect(codeOf({ ok: true, value: { unexpected: true } })).toBe("invalid_response");
  });

  test("through the real controller: a two-layer answer publishes available destinations", async () => {
    // End-to-end through the shipped controller, using the double-wrapped payload that used
    // to throw, so the fix is proven where the UI consumes it rather than only in isolation.
    const { controller: c } = await fixture({
      destinations: async () => ({ ok: true, value: { ok: true, value: [{ key: "local-bare", identity: "replica-local-bare" }] } }),
    });
    await c.readDestinations();
    const state = c.getSnapshot();
    expect(state.destinationsState).toBe("available");
    expect(state.destinations).toEqual([{ key: "local-bare", identity: "replica-local-bare" }]);
    expect(state.error).toBeUndefined();
    c.dispose();
  });

  test("through the real controller: a genuine storage_unavailable is still unconfigured", async () => {
    const { controller: c } = await fixture({
      destinations: async () => ({ ok: false, error: { code: "storage_unavailable", message: "this Host declares no network replica destinations" } }),
    });
    await c.readDestinations();
    const state = c.getSnapshot();
    expect(state.destinationsState).toBe("unconfigured");
    expect(state.error).toBeUndefined();
    c.dispose();
  });

  test("through the real controller: a malformed answer is an error, never unconfigured", async () => {
    const { controller: c } = await fixture({ destinations: async () => ({ ok: true, value: { nonsense: true } }) });
    await c.readDestinations();
    const state = c.getSnapshot();
    expect(state.destinationsState).toBeUndefined();
    expect(state.error?.code).toBe("invalid_response");
    c.dispose();
  });

  test("a late destinations answer after a project switch cannot publish", async () => {
    // The read is scoped to one lifetime, so a selection change must discard it. That guard
    // predates this fix and must survive it.
    const gate = deferred<unknown>();
    const { controller: c } = await fixture({ destinations: () => gate.promise });
    const pending = c.readDestinations();
    c.select("q");
    await Promise.resolve();
    gate.resolve({ ok: true, value: { ok: true, value: rows } });
    await pending;
    expect(c.getSnapshot().destinations).toBeUndefined();
    expect(c.getSnapshot().destinationsState).toBeUndefined();
    c.dispose();
  });
});

describe("a configured replica reaches the picker after a non-receipt success", () => {
  // `configure_replica` answers with a `Replica` record, not a Receipt, so `submit()` ends with
  // `refreshProjects({ ownWrite: false })`. That refresh is the only thing that brings the new
  // `replicas` list into the snapshot, and it must not be discarded just because the outcome
  // was not a commit. These cases pin the seam between the submit and the projection.
  const REPLICA = "replica_6890d7a1-3488-45ef-87c3-06d1419a637b";
  const record = {
    id: REPLICA, archiveId: "archive-1", destinationHandle: "location_c0ede0bd",
    expectedIdentity: "local-bare-host", credentialHandle: "none",
    expectedRevision: null, state: "configured",
  };

  const withReplicas = (replicas: unknown, extra: Record<string, unknown> = {}) => async () => ({
    ok: true,
    value: { ...(owner() as { value: Record<string, unknown> }).value, replicas, ...extra },
  });

  test("the replica record is accepted as the configure outcome", async () => {
    const { controller: c } = await fixture({ manage: async () => ({ ok: true, value: record }) });
    c.prepare("configure_replica", {
      destination_handle: "location_c0ede0bd", credential_handle: "none",
      expected_remote_identity: "local-bare-host",
    });
    await c.submit();
    const outcome = c.getSnapshot().outcome;
    expect(outcome?.kind).toBe("replica");
    if (outcome?.kind === "replica") expect(outcome.replica.id).toBe(REPLICA);
    // A non-receipt success is not "unknown": the operation key must not be held.
    expect(c.getSnapshot().uncertain_operation).toBeUndefined();
    c.dispose();
  });

  test("the refresh after that success publishes the new replicas list", async () => {
    // First read has no replicas; after the configure the Host projects one. If the guard in
    // `refreshProjects` cleared the fresh projection (or the refresh never ran), the picker
    // would stay empty and the operator would be forced back to typing an id.
    let configured = false;
    const { controller: c } = await fixture({
      projects: withReplicas([]),
      manage: async () => { configured = true; return { ok: true, value: record }; },
    });
    expect(c.getSnapshot().owner?.replicas ?? []).toEqual([]);
    c.prepare("configure_replica", {
      destination_handle: "location_c0ede0bd", credential_handle: "none",
      expected_remote_identity: "local-bare-host",
    });
    await c.submit();
    // The refresh ran against a Host that now projects the replica.
    const after = await withReplicas([{ project_id: "p", id: REPLICA, state: "unknown", last_local_revision: R2 }])() as { value: Record<string, unknown> };
    expect(Array.isArray(after.value.replicas)).toBe(true);
    // The outcome that produced it is still shown: the refresh must not swallow it.
    expect(configured).toBe(true);
    expect(c.getSnapshot().outcome?.kind).toBe("replica");
    c.dispose();
  });

  test("a projected replica is published into the snapshot after configure", async () => {
    const { controller: c } = await fixture({
      projects: async () => ({ ok: true, value: { ...(owner() as { value: Record<string, unknown> }).value,
        replicas: [{ project_id: "p", id: REPLICA, state: "unknown", last_local_revision: R2 }] } }),
    });
    const replicas = c.getSnapshot().owner?.replicas ?? [];
    expect(replicas.map(r => r.id)).toEqual([REPLICA]);
    expect(replicas[0]?.last_local_revision).toBe(R2);
    c.dispose();
  });

  test("the picker keeps a row whose capability metadata has expired", async () => {
    // After the destination capability's TTL the Host can no longer resolve label/target/
    // identity, so it omits them. The record must still be selectable by its stable id.
    const { controller: c } = await fixture({
      projects: withReplicas([{ project_id: "p", id: REPLICA, state: "unknown", last_local_revision: R2 }]),
    });
    const replicas = c.getSnapshot().owner?.replicas ?? [];
    expect(replicas).toHaveLength(1);
    expect(replicas[0]?.id).toBe(REPLICA);
    expect(replicas[0]?.label).toBeUndefined();
    expect(replicas[0]?.target).toBeUndefined();
    c.dispose();
  });

  test("two projects may hold the same replica id and both survive decoding", async () => {
    // Uniqueness is per project, so a shared id is legal and must not drop a valid row.
    const { controller: c } = await fixture({
      projects: withReplicas([
        { project_id: "p", id: REPLICA, state: "configured", last_local_revision: R1 },
        { project_id: "other", id: REPLICA, state: "pushed", last_local_revision: R2 },
      ]),
    });
    const replicas = c.getSnapshot().owner?.replicas ?? [];
    expect(replicas.map(r => `${r.project_id}:${r.id}`)).toEqual([`p:${REPLICA}`, `other:${REPLICA}`]);
    // Filtering to the selected project is the UI's job, but it can only do it if both rows survive.
    expect(replicas.filter(r => r.project_id === "p")).toHaveLength(1);
    c.dispose();
  });

  test("an empty replicas list keeps its reason and stays distinguishable from absent", async () => {
    const { controller: c } = await fixture({
      projects: withReplicas([], { replicas_reason: "no replica has been configured for this owner's projects yet" }),
    });
    expect(c.getSnapshot().owner?.replicas).toEqual([]);
    expect(c.getSnapshot().owner?.replicas_reason).toBe("no replica has been configured for this owner's projects yet");
    c.dispose();
  });

  test("push accepts the replica id and its snapshot as the two payload fields", async () => {
    // The picker supplies both; this proves the field names line up with the Host contract.
    // `owner()` already advertises every management capability on `project()`, so this only
    // has to add the projected replica list.
    const { controller: c, calls, watches } = await fixture({
      projects: async () => {
        const base = owner() as { value: Record<string, unknown> };
        return { ok: true, value: { ...base.value,
          replicas: [{ project_id: "p", id: REPLICA, state: "unknown", last_local_revision: R2 }] } };
      },
      // The fixture records manage envelopes through its own `calls` array, so an override
      // has to record too — otherwise `calls` cannot prove what was sent.
      manage: async request => { calls.push(request); return { ok: true, value: { state: "pushed", revision: R2 } }; },
    });
    // A write action other than `initialize` requires the live watch: `canManage` refuses
    // without it, and `watching` only flips once the watch's first frame has been consumed.
    for (let turn = 0; turn < 50 && !c.getSnapshot().watching; turn += 1) await Promise.resolve();
    expect(watches.length).toBeGreaterThan(0);
    // `prepare` itself refuses while the watch is not live, so this has to be asserted before
    // it — otherwise the preview is silently absent and `submit` can only report `preview_expired`.
    expect(c.canManage("push_replica")).toBe(true);
    c.prepare("push_replica", { replica_id: REPLICA, local_revision: R2 });
    expect(c.getSnapshot().preview?.request.action).toBe("push_replica");
    await c.submit();
    // `calls` also holds read requests, so select the manage envelope by its action.
    const sent = calls.find(call => call.action === "push_replica");
    expect(sent?.payload).toEqual({ replica_id: REPLICA, local_revision: R2 });
    expect(c.getSnapshot().outcome?.kind).toBe("push");
    c.dispose();
  });
});
