import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocationHandles } from "./handles.ts";
import { createReplicaMaintenance, type NativeReplicaTransport, type Replica, type ReplicaLease } from "./replication.ts";
import { success, type Actor, type Result } from "../../../modules/ensemble/contracts.ts";
const actor: Actor = { kind: "owner", ownerId: "owner", hostAuthorityId: "host", channel: "authenticated-remote" };
const signal = new AbortController().signal;
function val<T>(r: Result<T>): T { if (!r.ok)
    throw new Error(JSON.stringify(r.error)); return r.value; }
async function setup() {
    let remote: string | null = null;
    let pushes = 0;
    let lose = false;
    let authorized = true;
    const configs = new Map<string, Replica>();
    const handles = createLocationHandles({ authorizeSelection: async (_a, r) => success({ world: r.world, path: r.path, check: async () => authorized }) });
    const location = val(await handles.choose(actor, { kind: "replica", world: "host", path: mkdtempSync(join(tmpdir(), "replica-unit-")) }, signal));
    const lease: ReplicaLease = { destinationAllowed: () => true, head: async () => "a".repeat(40), remoteHead: async () => remote, push: async (_d, revision, expected) => { if (remote !== expected)
            throw new Error("CAS failed"); pushes++; remote = revision; if (lose)
            throw new Error("connection lost after publish"); }, fetch: async (_d, expected) => ({ candidateId: "quarantine", head: expected, readOnly: true }), isAncestor: async () => true, repository: "/tmp/repository-fixture", get: async (id) => configs.get(id), save: async (r) => { configs.set(r.id, r); } };
    const manager = createReplicaMaintenance({ handles, hostWorld: "host", access: { withOwner: async (_a, _id, _s, run) => run(lease) } });
    const replica = val(await manager.configure(actor, "archive", { destinationHandle: location.handle, credentialHandle: "none", expectedIdentity: "host" }, signal));
    return { manager, replica, lose: () => { lose = true; }, deny: () => { authorized = false; }, foreign: () => { remote = "b".repeat(40); }, pushes: () => pushes, configs };
}
test("lost push acknowledgement persists unknown and reconciles before any retry", async () => { const f = await setup(); f.lose(); const first = await f.manager.push(actor, "archive", f.replica.id, "a".repeat(40), signal); expect(!first.ok && first.error.code).toBe("outcome_unknown"); expect(f.configs.get(f.replica.id)?.state).toBe("unknown"); expect(val(await f.manager.push(actor, "archive", f.replica.id, "a".repeat(40), signal)).state).toBe("pushed"); expect(f.pushes()).toBe(1); });
test("remote changes and expired native location reject without sending", async () => { const f = await setup(); f.foreign(); const conflict = await f.manager.push(actor, "archive", f.replica.id, "a".repeat(40), signal); expect(!conflict.ok && conflict.error.code).toBe("remote_conflict"); f.deny(); expect((await f.manager.fetch(actor, "archive", f.replica.id, "b".repeat(40), signal)).ok).toBe(false); expect(f.pushes()).toBe(0); });

test("network-ness follows the deployment key, not the caller world", async () => {
    // A capability carrying a deployment key must route to the network transport
    // even when its world string is the Host world (the value a UI now sends from
    // the trusted deployment projection), and a caller-spoofed world must never
    // select the file branch.
    const configs = new Map<string, Replica>();
    const networkCalls: string[] = [];
    let remote: string | null = null;
    const transport: NativeReplicaTransport = {
        async authorize(_actor, _replica, _signal, context) { if (context) networkCalls.push(context.destinationKey); return { identity: "deployment-remote", destinationKey: context!.destinationKey }; },
        async head(_r, _s, context) { networkCalls.push(context.destinationKey); return remote; },
        async push(_r, revision, _exp, _s, context) { networkCalls.push(context.destinationKey); remote = revision; },
        async fetch(_r, expected, _s, context) { networkCalls.push(context.destinationKey); return { candidateId: "c", head: expected, readOnly: true }; },
    };
    const handles = createLocationHandles({ authorizeSelection: async (_a, r) => success({ world: r.world, path: r.path, check: async () => true, ...(r.kind === "replica" ? { deploymentKey: "mirror" } : {}) }) });
    const lease: ReplicaLease = {
        destinationAllowed: () => true, head: async () => "a".repeat(40), remoteHead: async () => null,
        push: async () => { throw new Error("file push must not run for a network capability"); },
        fetch: async () => { throw new Error("file fetch must not run for a network capability"); },
        isAncestor: async () => true, repository: "/tmp/repository-fixture",
        get: async id => configs.get(id), save: async r => { configs.set(r.id, r); },
    };
    const manager = createReplicaMaintenance({ handles, hostWorld: "host-b", network: transport, access: { withOwner: async (_a, _id, _s, run) => run(lease) } });
    // World string spoofed to the Host world; deploymentKey still present -> network.
    const chosen = val(await handles.choose(actor, { kind: "replica", world: "host-b", destinationKey: "mirror" }, signal));
    const replica = val(await manager.configure(actor, "archive", { destinationHandle: chosen.handle, credentialHandle: "native:replica", expectedIdentity: "deployment-remote" }, signal));
    expect(networkCalls).toContain("mirror");
    const pushed = await manager.push(actor, "archive", replica.id, "a".repeat(40), signal);
    expect(pushed.ok).toBe(true);
    expect(networkCalls.filter(c => c === "mirror").length).toBeGreaterThan(0);
});

test("a replica capability without a deployment key never reaches the network, whatever the world", async () => {
    let filePushes = 0;
    const configs = new Map<string, Replica>();
    const networkAuthorize = { calls: 0 };
    const transport: NativeReplicaTransport = {
        async authorize() { networkAuthorize.calls++; return { identity: "deployment-remote", destinationKey: "mirror" }; },
        async head() { throw new Error("network head must not run"); },
        async push() { throw new Error("network push must not run"); },
        async fetch() { throw new Error("network fetch must not run"); },
    };
    const handles = createLocationHandles({ authorizeSelection: async (_a, r) => success({ world: r.world, path: r.path, check: async () => true }) });
    // A file replica selection: world = Host world, path set, no deployment key.
    const location = val(await handles.choose(actor, { kind: "replica", world: "host-b", path: join(mkdtempSync(join(tmpdir(), "replica-file-")), "endpoint") }, signal));
    const lease: ReplicaLease = {
        destinationAllowed: () => true, head: async () => "a".repeat(40), remoteHead: async () => null,
        push: async () => { filePushes++; }, fetch: async (_d, expected) => ({ candidateId: "c", head: expected, readOnly: true }),
        isAncestor: async () => true, repository: "/tmp/repository-fixture",
        get: async id => configs.get(id), save: async r => { configs.set(r.id, r); },
    };
    const manager = createReplicaMaintenance({ handles, hostWorld: "host-b", network: transport, access: { withOwner: async (_a, _id, _s, run) => run(lease) } });
    const replica = val(await manager.configure(actor, "archive", { destinationHandle: location.handle, credentialHandle: "none", expectedIdentity: "host-b" }, signal));
    expect(networkAuthorize.calls).toBe(0);
    await manager.push(actor, "archive", replica.id, "a".repeat(40), signal);
    expect(filePushes).toBe(1);
    expect(networkAuthorize.calls).toBe(0);
});

test("a spoofed non-Host world without a deployment key is refused as a file shape, never written", async () => {
    const configs = new Map<string, Replica>();
    const handles = createLocationHandles({ authorizeSelection: async (_a, r) => success({ world: r.world, path: r.path, check: async () => true }) });
    const location = val(await handles.choose(actor, { kind: "replica", world: "spoofed-world", path: join(mkdtempSync(join(tmpdir(), "replica-spoof-")), "endpoint") }, signal));
    const lease: ReplicaLease = {
        destinationAllowed: () => true, head: async () => "a".repeat(40), remoteHead: async () => null,
        push: async () => { throw new Error("must not write a spoofed world"); },
        fetch: async (_d, expected) => ({ candidateId: "c", head: expected, readOnly: true }),
        isAncestor: async () => true, repository: "/tmp/repository-fixture",
        get: async id => configs.get(id), save: async r => { configs.set(r.id, r); },
    };
    const manager = createReplicaMaintenance({ handles, hostWorld: "host-b", access: { withOwner: async (_a, _id, _s, run) => run(lease) } });
    const configured = await manager.configure(actor, "archive", { destinationHandle: location.handle, credentialHandle: "none", expectedIdentity: "spoofed-world" }, signal);
    expect(configured.ok).toBe(false);
    if (!configured.ok) expect(configured.error.code).toBe("not_authorized");
});

test("file fetch success reaches the lease with the canonical path and expected revision", async () => {
    const configs = new Map<string, Replica>();
    const endpoint = join(mkdtempSync(join(tmpdir(), "replica-fetch-file-")), "endpoint");
    const fetchCalls: { destination: string; expected: string }[] = [];
    const remoteHeadCalls: string[] = [];
    let headCalls = 0;
    const handles = createLocationHandles({ authorizeSelection: async (_a, r) => success({ world: r.world, path: r.path, check: async () => true }) });
    const location = val(await handles.choose(actor, { kind: "replica", world: "host-b", path: endpoint }, signal));
    const lease: ReplicaLease = {
        destinationAllowed: () => true,
        head: async () => { headCalls++; return "a".repeat(40); },
        remoteHead: async (destination) => { remoteHeadCalls.push(destination); return "b".repeat(40); },
        push: async () => { throw new Error("push must not run during fetch"); },
        fetch: async (destination, expected) => { fetchCalls.push({ destination, expected }); return { candidateId: "quarantine-1", head: expected, readOnly: true }; },
        isAncestor: async () => true, repository: "/tmp/repository-fixture",
        get: async id => configs.get(id), save: async r => { configs.set(r.id, r); },
    };
    const manager = createReplicaMaintenance({ handles, hostWorld: "host-b", access: { withOwner: async (_a, _id, _s, run) => run(lease) } });
    const replica = val(await manager.configure(actor, "archive", { destinationHandle: location.handle, credentialHandle: "none", expectedIdentity: "host-b" }, signal));
    // Configure also probes `remoteHead`; reset so the assertions below describe only
    // the fetch operation under test, not the configure that set it up.
    fetchCalls.length = 0;
    remoteHeadCalls.length = 0;
    headCalls = 0;
    const result = val(await manager.fetch(actor, "archive", replica.id, "b".repeat(40), signal));
    // The engine really called the file lease, with the canonical path and the exact
    // expected revision; the returned candidate is what the lease produced.
    expect(fetchCalls).toEqual([{ destination: endpoint, expected: "b".repeat(40) }]);
    expect(remoteHeadCalls).toEqual([endpoint]);
    expect(headCalls).toBe(2); // before + after the transfer, for the authoritative-ref guard
    expect(result).toEqual({ candidateId: "quarantine-1", head: "b".repeat(40), readOnly: true });
});

test("network fetch success reaches the transport with the trusted key and identity", async () => {
    const configs = new Map<string, Replica>();
    const authorizeCalls: string[] = [];
    const headCalls: string[] = [];
    const fetchCalls: { destinationKey: string; identity: string; expected: string }[] = [];
    const transport: NativeReplicaTransport = {
        async authorize(_actor, _replica, _signal, context) { authorizeCalls.push(context!.destinationKey); return { identity: "deployment-remote", destinationKey: context!.destinationKey }; },
        async head(_r, _s, context) { headCalls.push(context.destinationKey); return "b".repeat(40); },
        async push() { throw new Error("push must not run during fetch"); },
        async fetch(_r, expected, _s, context, capability) { fetchCalls.push({ destinationKey: context.destinationKey, identity: capability.identity, expected }); return { candidateId: "net-1", head: expected, readOnly: true }; },
    };
    const handles = createLocationHandles({ authorizeSelection: async (_a, r) => success({ world: r.world, path: r.path, check: async () => true, ...(r.kind === "replica" ? { deploymentKey: "mirror" } : {}) }) });
    const chosen = val(await handles.choose(actor, { kind: "replica", world: "host-b", destinationKey: "mirror" }, signal));
    const lease: ReplicaLease = {
        destinationAllowed: () => true,
        head: async () => "a".repeat(40),
        remoteHead: async () => { throw new Error("file remoteHead must not run for a network capability"); },
        push: async () => { throw new Error("file push must not run for a network capability"); },
        fetch: async () => { throw new Error("file fetch must not run for a network capability"); },
        isAncestor: async () => true, repository: "/tmp/repository-fixture",
        get: async id => configs.get(id), save: async r => { configs.set(r.id, r); },
    };
    const manager = createReplicaMaintenance({ handles, hostWorld: "host-b", network: transport, access: { withOwner: async (_a, _id, _s, run) => run(lease) } });
    const replica = val(await manager.configure(actor, "archive", { destinationHandle: chosen.handle, credentialHandle: "native:replica", expectedIdentity: "deployment-remote" }, signal));
    // Configure already authorized and probed the remote head; reset so the assertions
    // describe only the fetch operation under test.
    authorizeCalls.length = 0;
    headCalls.length = 0;
    const result = val(await manager.fetch(actor, "archive", replica.id, "b".repeat(40), signal));
    // The engine really called the network transport, threading the deployment key
    // through the context and the identity through the per-call capability. The file
    // lease was never touched.
    expect(authorizeCalls).toEqual(["mirror"]);
    expect(headCalls).toEqual(["mirror"]);
    expect(fetchCalls).toEqual([{ destinationKey: "mirror", identity: "deployment-remote", expected: "b".repeat(40) }]);
    expect(result).toEqual({ candidateId: "net-1", head: "b".repeat(40), readOnly: true });
});

test("network fetch refuses when the remote moved, and classifies a transport failure without leaking it", async () => {
    const configs = new Map<string, Replica>();
    let remote: string | null = "b".repeat(40);
    let fail = false;
    const transport: NativeReplicaTransport = {
        async authorize(_a, _r, _s, context) { return { identity: "deployment-remote", destinationKey: context!.destinationKey }; },
        async head() { return remote; },
        async push() { throw new Error("push must not run during fetch"); },
        async fetch(_r, expected, _s, _c, _cap) { if (fail) throw new Error(`provider secret https://user:tok@git.internal.invalid/archive.git`); return { candidateId: "net-1", head: expected, readOnly: true }; },
    };
    const handles = createLocationHandles({ authorizeSelection: async (_a, r) => success({ world: r.world, path: r.path, check: async () => true, ...(r.kind === "replica" ? { deploymentKey: "mirror" } : {}) }) });
    const chosen = val(await handles.choose(actor, { kind: "replica", world: "host-b", destinationKey: "mirror" }, signal));
    const lease: ReplicaLease = {
        destinationAllowed: () => true, head: async () => "a".repeat(40), remoteHead: async () => null,
        push: async () => {}, fetch: async () => ({ candidateId: "c", head: "b".repeat(40), readOnly: true }),
        isAncestor: async () => true, repository: "/tmp/repository-fixture",
        get: async id => configs.get(id), save: async r => { configs.set(r.id, r); },
    };
    const manager = createReplicaMaintenance({ handles, hostWorld: "host-b", network: transport, access: { withOwner: async (_a, _id, _s, run) => run(lease) } });
    const replica = val(await manager.configure(actor, "archive", { destinationHandle: chosen.handle, credentialHandle: "native:replica", expectedIdentity: "deployment-remote" }, signal));
    // Remote moved away from expected: the engine refuses before fetching.
    remote = "c".repeat(40);
    const moved = await manager.fetch(actor, "archive", replica.id, "b".repeat(40), signal);
    expect(moved.ok).toBe(false);
    if (!moved.ok) expect(moved.error.code).toBe("remote_conflict");
    // A transport failure is turned into the fixed sentence, never the provider text.
    remote = "b".repeat(40);
    fail = true;
    const failed = await manager.fetch(actor, "archive", replica.id, "b".repeat(40), signal);
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
        expect(failed.error.code).toBe("storage_unavailable");
        expect(failed.error.message).not.toContain("tok");
        expect(failed.error.message).not.toContain("git.internal.invalid");
    }
});
