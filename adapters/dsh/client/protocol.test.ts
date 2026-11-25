/**
 * The `current_owner` contract, on the Client side.
 *
 * The Host reports who the authenticated caller is on the owner catalogue, and that report
 * is the **only** legitimate source for a grant subject: the Host derives it from the
 * trusted connection, never from a request payload. Everything here exists because a
 * fabricated or leniently-decoded identity would silently build a grant for the wrong
 * actor — the failure mode that made the fresh journey unprovable in the first place.
 *
 * @module adapters/dsh/client/protocol.test
 */
import { describe, expect, test } from "bun:test";
import { ClientFailure, decodeOwner, decodeDeployment, deploymentSourceWorld, locationWorld, decodeGrantSubjects, grantSubjects, decodeReplicaHandles, decodeReplicas, decodeHandles, decodeBindingDescriptor, decodeBindingState, decodeProjects, joinWorkspace, type ProjectCard } from "./protocol.ts";

/** A complete owner answer, with the subject this file varies. */
const answer = (current_owner: unknown) => ({
  ok: true,
  value: {
    capabilities: ["initialize"],
    root_handles: ["default"],
    source_handles: [],
    destination_handles: [],
    projects: [],
    current_owner,
  },
});

const SUBJECT = { kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" } as const;

/** A complete catalogue row, with the active-binding descriptor under test. */
const row = (binding?: unknown, binding_state?: unknown) => ({
  project_id: "project-a",
  title: "Cache consistency",
  read_revision: "a".repeat(40),
  authorization_epoch: 3,
  capabilities: ["read", "write"],
  ...(binding === undefined ? {} : { binding }),
  ...(binding_state === undefined ? {} : { binding_state }),
});

/** The descriptor a bound project publishes: two ids and the active claim. */
const DESCRIPTOR = {
  native_workspace_ref: "workspace-1",
  canonical_address: "/home/user/projects/vcup-skills",
  active: true as const,
};

/** Decode one row through the real `projects` answer shape. */
const decode = (value: unknown): readonly ProjectCard[] => decodeProjects({ ok: true, value: { projects: [value] } });

describe("current_owner", () => {
  test("a well-formed owner subject is decoded exactly", () => {
    expect(decodeOwner(answer(SUBJECT)).current_owner).toEqual(SUBJECT);
  });

  test("a missing subject is refused rather than defaulted", () => {
    // Defaulting would mean inventing an actor, so the whole catalogue read must fail.
    expect(() => decodeOwner(answer(undefined))).toThrow(ClientFailure);
  });

  test("a session subject is refused: this endpoint is owner-guarded", () => {
    // A session identity arriving here means the guard failed; building a grant from it
    // would attribute the archive to the wrong actor.
    expect(() => decodeOwner(answer({ kind: "session", sessionId: "s", rootSessionId: "r" }))).toThrow(ClientFailure);
  });

  test("an unknown kind is refused", () => {
    expect(() => decodeOwner(answer({ kind: "someone", ownerId: "o", hostAuthorityId: "h" }))).toThrow(ClientFailure);
  });

  test("empty or non-string ids are refused", () => {
    expect(() => decodeOwner(answer({ kind: "owner", ownerId: "", hostAuthorityId: "host-1" }))).toThrow(ClientFailure);
    expect(() => decodeOwner(answer({ kind: "owner", ownerId: "owner-1", hostAuthorityId: "" }))).toThrow(ClientFailure);
    expect(() => decodeOwner(answer({ kind: "owner", ownerId: 1, hostAuthorityId: "host-1" }))).toThrow(ClientFailure);
    expect(() => decodeOwner(answer({ kind: "owner", hostAuthorityId: "host-1" }))).toThrow(ClientFailure);
  });

  test("extra fields on the subject are refused, so the projection stays closed", () => {
    // Unknown keys are not ignored: the Client can only act safely on the three fields the
    // contract names, and the Host emits exactly those, so an extra one means the two sides
    // are not speaking the settled contract.
    expect(() => decodeOwner(answer({ kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1", extra: "x" }))).toThrow(ClientFailure);
    expect(() => decodeOwner(answer({ kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1", channel: "authenticated-remote" }))).toThrow(ClientFailure);
  });

  test("the other owner fields are still validated", () => {
    // Guards the surrounding decode from being loosened while this one is extended.
    expect(() => decodeOwner({ ok: true, value: { ...answer(SUBJECT).value, capabilities: "nope" } })).toThrow(ClientFailure);
  });
});

/**
 * The deployment projection, on the Client side.
 *
 * This field is the only honest source of the execution world a first-run owner
 * must put in a source descriptor, and the Host *enforces* whatever it declares. So
 * the decode is strict where it is present, and absence is a specific, visible
 * state — not something a Client may paper over with a default world name.
 */
describe("deployment", () => {
  /** An otherwise complete owner answer carrying `deployment`. */
  const withDeployment = (deployment: unknown) => ({
    ok: true,
    value: { ...answer(SUBJECT).value, ...(deployment === undefined ? {} : { deployment }) },
  });

  test("a well-formed projection decodes to exactly one field", () => {
    const owner = decodeOwner(withDeployment({ sourceWorld: "acceptance-host-world" }));
    expect(owner.deployment).toEqual({ sourceWorld: "acceptance-host-world" });
    // The value is carried verbatim: it is compared byte-for-byte by the Host.
    expect(decodeOwner(withDeployment({ sourceWorld: " padded-world " })).deployment).toEqual({ sourceWorld: " padded-world " });
  });

  test("absence is allowed and stated as unavailable, never defaulted", () => {
    // Old Hosts and other Clients' fixtures do not project it. Read views must still
    // work, so absence is not a decode failure ...
    const owner = decodeOwner(answer(SUBJECT));
    expect(owner.deployment).toBeUndefined();
    expect("deployment" in owner).toBe(false);
    // ... but the consumer gets a reason and no value, so `initialize` can be refused
    // in the UI instead of being attempted with a guessed world.
    expect(deploymentSourceWorld(owner)).toEqual({ available: false, reason: expect.any(String) });
    expect(deploymentSourceWorld(undefined)).toEqual({ available: false, reason: expect.any(String) });
  });

  test("presence with an empty or non-string world is refused, not treated as absent", () => {
    // The distinction matters: absent means "this Host does not say"; present-but-bad
    // means the Host is broken. Silently downgrading the second to the first would hide
    // a real deployment fault behind a UI message about a missing field.
    expect(() => decodeOwner(withDeployment({ sourceWorld: "" }))).toThrow(ClientFailure);
    expect(() => decodeOwner(withDeployment({ sourceWorld: "   " }))).toThrow(ClientFailure);
    expect(() => decodeOwner(withDeployment({ sourceWorld: 1 }))).toThrow(ClientFailure);
    expect(() => decodeOwner(withDeployment({ sourceWorld: null }))).toThrow(ClientFailure);
    expect(() => decodeOwner(withDeployment({}))).toThrow(ClientFailure);
    expect(() => decodeOwner(withDeployment("source-world"))).toThrow(ClientFailure);
    expect(() => decodeOwner(withDeployment(null))).toThrow(ClientFailure);
    expect(() => decodeOwner(withDeployment([]))).toThrow(ClientFailure);
  });

  test("unknown keys inside the projection are refused, so it stays closed", () => {
    // A URL, a credential reference or a second world would each be a deployment fact
    // the Client cannot safely choose between, so an extra key is a contract break.
    expect(() => decodeOwner(withDeployment({ sourceWorld: "w", hostWorld: "h" }))).toThrow(ClientFailure);
    expect(() => decodeOwner(withDeployment({ sourceWorld: "w", url: "https://invalid.example" }))).toThrow(ClientFailure);
    expect(() => decodeDeployment({ sourceWorld: "w", extra: true })).toThrow(ClientFailure);
  });

  test("the available branch carries the Host's own string, unchanged", () => {
    const answerValue = deploymentSourceWorld({ deployment: { sourceWorld: "the-source-world" } });
    expect(answerValue).toEqual({ available: true, sourceWorld: "the-source-world" });
    // No path, no URL and no `/` — this is a label, and a Client that showed a path
    // here would be implying the world is a filesystem location.
    expect(JSON.stringify(answerValue)).not.toContain("/");
  });

  test("the rest of the catalogue is still decoded when the projection is present", () => {
    const owner = decodeOwner({ ok: true, value: { ...withDeployment({ sourceWorld: "w" }).value, projects: [{ project_id: "p", title: "t", read_revision: "r".repeat(40), authorization_epoch: 2, capabilities: ["read"] }] } });
    expect(owner.projects.map(project => project.project_id)).toEqual(["p"]);
    expect(owner.current_owner).toEqual(SUBJECT);
    expect(owner.deployment).toEqual({ sourceWorld: "w" });
  });
});

/**
 * The **two** deployment worlds, and what a location may be filled with.
 *
 * The defect this covers, measured against the real authorizer rather than assumed:
 * `root`/`destination`/`backup` are accepted only in the Host-local world, `source`
 * only in the source world, and the two labels need not be equal. A Client that
 * projected one value, or substituted one for the other, would let a user submit a
 * selection the Host refuses — or, worse, appear to work because a fixture declared
 * both labels identical.
 *
 * So the cases below use *distinct* labels throughout. A test that reused one label
 * for both fields could not tell a correct mapping from a swapped one.
 */
describe("archiveWorld and locationWorld", () => {
  const SOURCE = "source-a";
  const ARCHIVE = "host-b";
  const full = { sourceWorld: SOURCE, archiveWorld: ARCHIVE } as const;

  test("both worlds decode, and stay distinct", () => {
    const owner = decodeOwner({ ok: true, value: { ...answer(SUBJECT).value, deployment: full } });
    expect(owner.deployment).toEqual({ sourceWorld: SOURCE, archiveWorld: ARCHIVE });
    // The whole point: one is not the other.
    expect(owner.deployment?.sourceWorld).not.toBe(owner.deployment?.archiveWorld);
  });

  test("an older Host that projects only the source world still decodes", () => {
    // Compatibility, not precedence: every read view must keep working, and the
    // archive kinds simply become unavailable rather than borrowing the source label.
    const owner = decodeOwner({ ok: true, value: { ...answer(SUBJECT).value, deployment: { sourceWorld: SOURCE } } });
    expect(owner.deployment).toEqual({ sourceWorld: SOURCE });
    expect("archiveWorld" in (owner.deployment ?? {})).toBe(false);
  });

  test("archiveWorld without sourceWorld is refused: the initialize path needs the source world", () => {
    expect(() => decodeOwner({ ok: true, value: { ...answer(SUBJECT).value, deployment: { archiveWorld: ARCHIVE } } })).toThrow(ClientFailure);
    expect(() => decodeDeployment({ archiveWorld: ARCHIVE })).toThrow(ClientFailure);
  });

  test("archiveWorld is validated exactly like the source world when present", () => {
    for (const bad of ["", "   ", 1, null, {}, []]) {
      expect(() => decodeDeployment({ sourceWorld: SOURCE, archiveWorld: bad })).toThrow(ClientFailure);
    }
    // Extra keys are still refused, including a plausible-looking second alias.
    expect(() => decodeDeployment({ sourceWorld: SOURCE, archiveWorld: ARCHIVE, hostWorld: ARCHIVE })).toThrow(ClientFailure);
    expect(() => decodeDeployment({ sourceWorld: SOURCE, archiveWorld: ARCHIVE, url: "https://invalid.example" })).toThrow(ClientFailure);
  });

  test("values are carried verbatim, not normalised", () => {
    expect(decodeDeployment({ sourceWorld: " s ", archiveWorld: " a " })).toEqual({ sourceWorld: " s ", archiveWorld: " a " });
  });

  test("each kind resolves in exactly one world, and never borrows the other", () => {
    const owner = { deployment: full };
    expect(locationWorld(owner, "source")).toEqual({ available: true, world: SOURCE });
    expect(locationWorld(owner, "destination")).toEqual({ available: true, world: ARCHIVE });
    expect(locationWorld(owner, "backup")).toEqual({ available: true, world: ARCHIVE });
    // A swapped mapping would still "have a value"; these make the direction explicit.
    expect(locationWorld(owner, "backup")).not.toEqual({ available: true, world: SOURCE });
    expect(locationWorld(owner, "source")).not.toEqual({ available: true, world: ARCHIVE });
  });

  test("without an archive world the archive kinds are unavailable, not defaulted", () => {
    // The compatibility case above, seen from the consumer: an old Host can read, but
    // it must not appear to offer an archive location.
    const owner = { deployment: { sourceWorld: SOURCE } };
    expect(locationWorld(owner, "source")).toEqual({ available: true, world: SOURCE });
    for (const kind of ["destination", "backup"] as const) {
      const answerValue = locationWorld(owner, kind);
      expect(answerValue.available).toBe(false);
      if (answerValue.available) throw new Error("unreachable");
      // The reason names the fact and must never be satisfied by the source label.
      expect(answerValue.reason).toContain("Host-local");
      expect(answerValue.reason).not.toContain(SOURCE);
    }
  });

  test("no owner context at all is unavailable with a reason, for every kind", () => {
    for (const kind of ["source", "destination", "backup"] as const) {
      const answerValue = locationWorld(undefined, kind);
      expect(answerValue.available).toBe(false);
      if (answerValue.available) throw new Error("unreachable");
      expect(answerValue.reason).toEqual(expect.any(String));
    }
  });

  test("no available result ever carries a path, URL or credential shape", () => {
    for (const kind of ["source", "destination", "backup"] as const) {
      const answerValue = locationWorld({ deployment: full }, kind);
      expect(answerValue.available).toBe(true);
      expect(JSON.stringify(answerValue)).not.toContain("/");
      expect(JSON.stringify(answerValue)).not.toContain("://");
    }
  });

  test("a deployment that declares both worlds equal keeps working", () => {
    // The acceptance fixture declares one label for both fields. That is a legitimate
    // (if unrepresentative) deployment, and it must not break — the mapping is by
    // kind, so equal labels simply mean the same answer twice. This case exists so a
    // future "reject equal worlds" idea cannot silently break every fixture lane.
    const same = { sourceWorld: "acceptance-host-world", archiveWorld: "acceptance-host-world" };
    expect(locationWorld({ deployment: same }, "source")).toEqual({ available: true, world: "acceptance-host-world" });
    expect(locationWorld({ deployment: same }, "destination")).toEqual({ available: true, world: "acceptance-host-world" });
    expect(locationWorld({ deployment: same }, "backup")).toEqual({ available: true, world: "acceptance-host-world" });
  });
});

/**
 * Grant-subject candidates, on the Client side.
 *
 * The failure this covers: a grant whose `subject` is built from a wrong id pair
 * authorizes **nobody**, and nothing at the wire tells the user that. `sameActor`
 * compares `(rootSessionId, sessionId)` as a pair, so a candidate that copies one
 * into the other is not a cosmetic bug — it is a silently useless grant. Hence the
 * strictness here, and hence the explicit "root is not copied" assertions.
 */
describe("grant_subjects", () => {
  /** An owner answer carrying the candidates under test. */
  const withSubjects = (grant_subjects: unknown, extra: Record<string, unknown> = {}) => ({
    ok: true,
    value: { ...answer(SUBJECT).value, ...(grant_subjects === undefined ? {} : { grant_subjects }), ...extra },
  });
  const ROOT = { kind: "session" as const, sessionId: "root-1", rootSessionId: "root-1", name: "lead" };
  const CHILD = { kind: "session" as const, sessionId: "child-1", rootSessionId: "root-1", name: "reviewer", activity: "inactive" as const, depth: 1 };

  test("candidates decode with both ids kept distinct", () => {
    const owner = decodeOwner(withSubjects([ROOT, CHILD]));
    expect(owner.grant_subjects).toEqual([ROOT, CHILD]);
    // The child's root is the ancestor, not itself: this is the assertion that would
    // fail if the Host ever projected a copied id.
    expect(owner.grant_subjects?.[1]?.rootSessionId).toBe("root-1");
    expect(owner.grant_subjects?.[1]?.rootSessionId).not.toBe(owner.grant_subjects?.[1]?.sessionId);
  });

  test("absence is allowed, and the UI is told why rather than shown a dead form", () => {
    // An older Host: every read still works, but nothing can be offered.
    const owner = decodeOwner(withSubjects(undefined));
    expect(owner.grant_subjects).toBeUndefined();
    const seam = grantSubjects(owner);
    // The authenticated owner is still selectable — that is not a session candidate
    // and must not disappear just because the Host lists none.
    expect(seam.subjects).toEqual([SUBJECT]);
    expect(seam.reason).toEqual(expect.any(String));

    // A Host that says "none, because X" keeps X, so the UI can explain the fix.
    const explained = decodeOwner(withSubjects([], { grant_subjects_reason: "no native Session is registered yet" }));
    expect(grantSubjects(explained).reason).toBe("no native Session is registered yet");
  });

  test("the reason is not surfaced when candidates exist", () => {
    // Otherwise a stale reason would sit under a populated picker.
    const seam = grantSubjects({ current_owner: SUBJECT, grant_subjects: [ROOT, CHILD], grant_subjects_reason: "stale" });
    expect(seam.reason).toBeUndefined();
  });

  test("the owner is always offered first and is derived from current_owner, not a caller", () => {
    const seam = grantSubjects({ current_owner: SUBJECT, grant_subjects: [ROOT] });
    expect(seam.subjects[0]).toEqual({ kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" });
    expect(seam.subjects[1]).toEqual({ kind: "session", sessionId: "root-1", rootSessionId: "root-1" });
    // The candidate's display name is not part of the identity that gets submitted.
    expect(seam.subjects[1]).not.toHaveProperty("name");
  });

  test("a malformed or untrusted row refuses the whole list", () => {
    // Repairing one row would mean guessing an identity that the backend then
    // matches against nothing, so the list fails closed instead.
    for (const bad of [
      [{ kind: "owner", ownerId: "o", hostAuthorityId: "h" }],            // wrong kind
      [{ kind: "session", sessionId: "", rootSessionId: "r" }],           // empty id
      [{ kind: "session", sessionId: "s" }],                              // missing root
      [{ kind: "session", sessionId: "s", rootSessionId: "" }],           // empty root
      [{ kind: "session", sessionId: 1, rootSessionId: "r" }],            // wrong type
      [{ kind: "session", sessionId: "s", rootSessionId: "r", extra: 1 }],// unknown key
      [{ kind: "session", sessionId: "s", rootSessionId: "r", name: "" }],// empty name
      [{ kind: "session", sessionId: "s", rootSessionId: "r", activity: "gone" }],
      [{ kind: "session", sessionId: "s", rootSessionId: "r", depth: -1 }],
      [{ kind: "session", sessionId: "s", rootSessionId: "r" }, { kind: "session", sessionId: "s", rootSessionId: "r" }], // duplicate
      "not-an-array",
    ]) {
      expect(() => decodeGrantSubjects(bad as unknown), JSON.stringify(bad)).toThrow(ClientFailure);
    }
  });

  test("the list is bounded", () => {
    const many = Array.from({ length: 257 }, (_, index) => ({ kind: "session", sessionId: `s-${index}`, rootSessionId: "r" }));
    expect(() => decodeGrantSubjects(many)).toThrow(ClientFailure);
  });

  test("a non-resident candidate decodes with no activity and no depth", () => {
    // A persisted Session is not "inactive"; it is simply not loaded. The Host omits
    // `activity`, and the decoder must accept that absence rather than demand a state
    // the Host cannot honestly report.
    const persisted = { kind: "session" as const, sessionId: "p-1", rootSessionId: "p-1" };
    const owner = decodeOwner(withSubjects([persisted]));
    expect(owner.grant_subjects).toEqual([persisted]);
    expect(owner.grant_subjects?.[0]).not.toHaveProperty("activity");
    expect(owner.grant_subjects?.[0]).not.toHaveProperty("depth");
  });

  test("an explicit depth of zero is kept, not treated as absent", () => {
    // `0` is meaningful (a top-level Session); a truthiness check would drop it.
    const root = { kind: "session" as const, sessionId: "r-1", rootSessionId: "r-1", depth: 0 };
    expect(decodeOwner(withSubjects([root])).grant_subjects?.[0]?.depth).toBe(0);
  });

  test("no candidate can smuggle a credential or path shape through name", () => {
    // `name` is display text only; it is not part of the submitted identity, but it
    // must not look like it carries a secret or a location either.
    const owner = decodeOwner(withSubjects([{ kind: "session", sessionId: "s", rootSessionId: "r", name: "reviewer" }]));
    const seam = grantSubjects(owner);
    expect(JSON.stringify(seam.subjects)).not.toContain("reviewer");
  });
});

/**
 * Bindable replica capabilities.
 *
 * A replica has two real shapes and the discriminator is a deployment fact: a capability with
 * a `deploymentKey` is the network shape, and its absence is a Host-local **file** shape
 * (`replication.ts:208-210`). These tests exist because a flat record with a required key
 * silently dropped every legitimate file replica.
 */
describe("replica_handles", () => {
  const NETWORK = {
    handle: "location_net", kind: "replica" as const, world: "host-world",
    expires_at: 1_800_000_000_000, label: "offsite-a",
    target: "network" as const, deployment_key: "offsite-a", identity: "remote-identity-a",
  };
  const FILE = {
    handle: "location_file", kind: "replica" as const, world: "host-world",
    label: "replicas", target: "file" as const,
    // The engine requires this to equal the capability's world for a file replica.
    identity: "host-world",
  };
  const withReplicas = (replica_handles: unknown, extra: Record<string, unknown> = {}) => ({
    ok: true,
    value: { ...answer(SUBJECT).value, ...(replica_handles === undefined ? {} : { replica_handles }), ...extra },
  });

  test("a network capability decodes with its declared key", () => {
    expect(decodeOwner(withReplicas([NETWORK])).replica_handles).toEqual([NETWORK]);
  });

  test("a file capability decodes without any deployment key", () => {
    // The regression this guards: a required `deployment_key` dropped this row.
    const decoded = decodeOwner(withReplicas([FILE])).replica_handles;
    expect(decoded).toEqual([FILE]);
    expect(decoded?.[0]).not.toHaveProperty("deployment_key");
  });

  test("both shapes decode together, keeping their targets apart", () => {
    const decoded = decodeOwner(withReplicas([NETWORK, FILE])).replica_handles;
    expect(decoded?.map(item => item.target)).toEqual(["network", "file"]);
    expect(decoded?.[0]).toHaveProperty("deployment_key");
    expect(decoded?.[1]).not.toHaveProperty("deployment_key");
  });

  test("absence is allowed, so an older Host still decodes", () => {
    expect(decodeOwner(withReplicas(undefined)).replica_handles).toBeUndefined();
  });

  test("an empty list is a distinct statement from an absent one", () => {
    const owner = decodeOwner(withReplicas([], { replica_handles_reason: "no capability authorized yet" }));
    expect(owner.replica_handles).toEqual([]);
    expect(owner.replica_handles_reason).toBe("no capability authorized yet");
  });

  test("a file row carrying a deployment key is refused, not reinterpreted as network", () => {
    expect(() => decodeReplicaHandles([{ ...FILE, deployment_key: "offsite-a" }])).toThrow(ClientFailure);
  });

  test("a network row without a usable key is refused, not demoted to file", () => {
    for (const bad of [
      { ...NETWORK, deployment_key: undefined },
      { ...NETWORK, deployment_key: "" },
      { ...NETWORK, deployment_key: 1 },
    ]) {
      expect(() => decodeReplicaHandles([bad as unknown]), JSON.stringify(bad).slice(0, 80)).toThrow(ClientFailure);
    }
  });

  test("an unknown or missing target is refused", () => {
    const { target: _omitted, ...withoutTarget } = FILE;
    expect(() => decodeReplicaHandles([withoutTarget as unknown])).toThrow(ClientFailure);
    expect(() => decodeReplicaHandles([{ ...FILE, target: "disk" }])).toThrow(ClientFailure);
  });

  test("a malformed row refuses the whole list", () => {
    for (const bad of [
      [{ ...NETWORK, kind: "destination" }],
      [{ ...NETWORK, handle: "" }],
      [{ ...FILE, world: "" }],
      [{ ...FILE, label: "" }],
      [{ ...FILE, identity: "" }],
      [{ ...FILE, handle: 1 }],
      [{ ...FILE, extra: "x" }],
      [{ ...FILE, expires_at: -1 }],
      [FILE, FILE],
      "not-an-array",
      Array.from({ length: 257 }, (_, index) => ({ ...FILE, handle: `h-${index}` })),
    ]) {
      expect(() => decodeReplicaHandles(bad as unknown), JSON.stringify(bad).slice(0, 120)).toThrow(ClientFailure);
    }
  });

  test("no URL, credential or absolute path can ride along", () => {
    expect(() => decodeReplicaHandles([{ ...NETWORK, url: "https://example.invalid" }])).toThrow(ClientFailure);
    expect(() => decodeReplicaHandles([{ ...NETWORK, credential: "secret" }])).toThrow(ClientFailure);
    expect(() => decodeReplicaHandles([{ ...FILE, path: "/home/secret/place" }])).toThrow(ClientFailure);
    expect(JSON.stringify(decodeReplicaHandles([NETWORK, FILE]))).not.toContain("http");
  });

  test("replica capabilities never leak into destination_handles", () => {
    const owner = decodeOwner({
      ok: true,
      value: { ...answer(SUBJECT).value, destination_handles: ["dest-1"], replica_handles: [NETWORK, FILE] },
    });
    expect(owner.destination_handles).toEqual(["dest-1"]);
    expect(owner.destination_handles).not.toContain(NETWORK.handle);
    expect(owner.destination_handles).not.toContain(FILE.handle);
  });
});

/**
 * Already-configured replicas.
 *
 * These are addressed by `id`, which is what `push_replica`/`fetch_replica` take. The
 * distinction from `replica_handles` matters: that list is "what I may configure", this one is
 * "what exists". The capability-derived fields are optional because the destination handle
 * expires, and a missing label is a normal state the UI renders as the id.
 */
describe("replicas", () => {
  const FULL = {
    project_id: "project-p", id: "replica_1", state: "pushed" as const,
    expected_revision: "rev-remote-1", last_local_revision: "rev-local-9",
    label: "offsite-a", target: "network" as const, identity: "remote-identity-a",
  };
  const BARE = { project_id: "project-p", id: "replica_2", state: "configured" as const };
  const withReplicas = (replicas: unknown, extra: Record<string, unknown> = {}) => ({
    ok: true,
    value: { ...answer(SUBJECT).value, ...(replicas === undefined ? {} : { replicas }), ...extra },
  });

  test("a resolved record decodes with every field", () => {
    expect(decodeOwner(withReplicas([FULL])).replicas).toEqual([FULL]);
  });

  test("an expired capability leaves a usable record: id and state survive, label is absent", () => {
    // The regression this guards: demanding a label would drop a real, addressable replica.
    const decoded = decodeOwner(withReplicas([BARE])).replicas;
    expect(decoded).toEqual([BARE]);
    expect(decoded?.[0]).not.toHaveProperty("label");
    expect(decoded?.[0]).not.toHaveProperty("target");
    expect(decoded?.[0]).not.toHaveProperty("identity");
  });

  test("absence is allowed, so an older Host still decodes", () => {
    expect(decodeOwner(withReplicas(undefined)).replicas).toBeUndefined();
  });

  test("an empty list is a distinct statement from an absent one", () => {
    const owner = decodeOwner(withReplicas([], { replicas_reason: "no replica configured yet" }));
    expect(owner.replicas).toEqual([]);
    expect(owner.replicas_reason).toBe("no replica configured yet");
  });

  test("a malformed or half row refuses the whole list", () => {
    for (const bad of [
      [{ ...BARE, id: "" }],
      // No project: the UI could not tell which form this belongs to.
      [{ ...BARE, project_id: "" }],
      [{ id: BARE.id, state: BARE.state }],
      [{ ...BARE, state: "gone" }],
      [{ ...BARE, expected_revision: "" }],
      [{ ...BARE, label: 1 }],
      [{ ...BARE, target: "disk" }],
      // A target implies an identity; without it the UI would have to guess.
      [{ ...BARE, target: "network" }],
      // A label without a target is a half-row too.
      [{ ...BARE, label: "offsite-a" }],
      // Unknown keys are refused, so credential/destination handles cannot arrive.
      [{ ...FULL, credentialHandle: "secret" }],
      [{ ...FULL, destinationHandle: "location_1" }],
      [{ ...FULL, archiveId: "a" }],
      // Same project, same id: a true duplicate.
      [FULL, { ...FULL }],
      "not-an-array",
      Array.from({ length: 257 }, (_, index) => ({ ...BARE, id: `r-${index}` })),
    ]) {
      expect(() => decodeReplicas(bad as unknown), JSON.stringify(bad).slice(0, 120)).toThrow(ClientFailure);
    }
  });

  test("no credential, handle, URL or path can reach the browser", () => {
    // The stored record carries both handles; the projection must never forward them.
    const decoded = JSON.stringify(decodeReplicas([FULL, BARE]));
    expect(decoded).not.toContain("credential");
    expect(decoded).not.toContain("location_");
    expect(decoded).not.toContain("http");
    expect(decoded).not.toContain("/home/");
  });

  test("replicas from two projects stay distinguishable by project_id", () => {
    // The wrong-target regression: an owner who can read P and Q must not have Q's replica
    // offered in P's form, so every row carries the project it was read under.
    const fromP = { project_id: "project-p", id: "replica_1", state: "configured" as const };
    const fromQ = { project_id: "project-q", id: "replica_2", state: "pushed" as const };
    const decoded = decodeOwner(withReplicas([fromP, fromQ])).replicas;
    expect(decoded?.map(item => item.project_id)).toEqual(["project-p", "project-q"]);
    // The UI filters on its own selection; this proves the data allows it.
    expect(decoded?.filter(item => item.project_id === "project-p").map(item => item.id)).toEqual(["replica_1"]);
    expect(decoded?.filter(item => item.project_id === "project-q").map(item => item.id)).toEqual(["replica_2"]);
  });

  test("the same replica id in two different projects is legitimate, not a duplicate", () => {
    // Two archives may hold the same id; uniqueness is per project, so this must decode.
    const sameIdP = { project_id: "project-p", id: "replica_shared", state: "configured" as const };
    const sameIdQ = { project_id: "project-q", id: "replica_shared", state: "pushed" as const };
    const decoded = decodeOwner(withReplicas([sameIdP, sameIdQ])).replicas;
    expect(decoded).toHaveLength(2);
    expect(decoded?.map(item => item.project_id)).toEqual(["project-p", "project-q"]);
  });

  test("configured replicas never mix with configurable capabilities", () => {
    const CAP = {
      handle: "location_net", kind: "replica" as const, world: "host-world", label: "offsite-a",
      target: "network" as const, deployment_key: "offsite-a", identity: "remote-identity-a",
    };
    const owner = decodeOwner({ ok: true, value: { ...answer(SUBJECT).value, replica_handles: [CAP], replicas: [FULL] } });
    expect(owner.replica_handles).toHaveLength(1);
    expect(owner.replicas).toHaveLength(1);
    // One is addressed by a capability handle, the other by its own id.
    expect(owner.replica_handles?.[0]).toHaveProperty("handle");
    expect(owner.replicas?.[0]).not.toHaveProperty("handle");
    expect(owner.replicas?.[0]).toHaveProperty("id");
  });
});

/**
 * Backup handles.
 *
 * `restore` and `plan_maintenance` both resolve their `backup_handle` with
 * `handles.use(actor, handle, "backup")`, so a handle from a backup-purpose `choose` had no
 * projection to reach it: the UI could only offer `destination` handles, which those calls
 * refuse. This list is the recovery path, not an optional extra.
 */
describe("backup_handles", () => {
  const withBackups = (backup_handles: unknown, extra: Record<string, unknown> = {}) => ({
    ok: true,
    value: { ...answer(SUBJECT).value, ...(backup_handles === undefined ? {} : { backup_handles }), ...extra },
  });

  test("live backup handles decode in the Host's order", () => {
    expect(decodeOwner(withBackups(["location_b1", "location_b2"])).backup_handles).toEqual(["location_b1", "location_b2"]);
  });

  test("absence is allowed, so an older Host still decodes", () => {
    expect(decodeOwner(withBackups(undefined)).backup_handles).toBeUndefined();
  });

  test("an empty list is a distinct statement from an absent one", () => {
    const owner = decodeOwner(withBackups([], { backup_handles_reason: "choose a backup location first" }));
    expect(owner.backup_handles).toEqual([]);
    expect(owner.backup_handles_reason).toBe("choose a backup location first");
  });

  test("malformed lists refuse rather than yield an unusable choice", () => {
    for (const bad of [
      [""],
      [1],
      [{ handle: "location_b1" }],
      ["location_b1", "location_b1"],
      "not-an-array",
      Array.from({ length: 257 }, (_, index) => `location_b${index}`),
    ]) {
      expect(() => decodeHandles(bad as unknown), JSON.stringify(bad).slice(0, 80)).toThrow(ClientFailure);
    }
  });

  test("backup handles stay separate from destination handles", () => {
    // The kinds are different roles: `backup.destination_handle` resolves as destination,
    // `restore.backup_handle` as backup. Merging them would offer a handle the backend rejects.
    const owner = decodeOwner({
      ok: true,
      value: { ...answer(SUBJECT).value, destination_handles: ["location_d1"], backup_handles: ["location_b1"] },
    });
    expect(owner.destination_handles).toEqual(["location_d1"]);
    expect(owner.backup_handles).toEqual(["location_b1"]);
    expect(owner.destination_handles).not.toContain("location_b1");
    expect(owner.backup_handles).not.toContain("location_d1");
  });

  test("the contract is a string[], so no path or endpoint can ride in a field", () => {
    // Honest scope: handles are opaque to the Client, so the decoder cannot tell an opaque id
    // from a path-looking string, and does not pretend to. What IS guaranteed here is the
    // shape — a bare string per entry, never an object carrying a path, URL or credential —
    // which is why a Host cannot smuggle a location through a structured field.
    const owner = decodeOwner(withBackups(["location_b1"]));
    expect(owner.backup_handles).toEqual(["location_b1"]);
    expect(typeof owner.backup_handles?.[0]).toBe("string");
    // An object entry is refused precisely because it could carry extra location data.
    expect(() => decodeHandles([{ handle: "location_b1", path: "/home/user/backups" }])).toThrow(ClientFailure);
  });
});

/**
 * The catalogue row a browser needs to join "this Session's Workspace" to "this project".
 *
 * The gap this file pins: the owner catalogue carried only `binding_id`, which proves a
 * project *has* a binding but never says which native Workspace it maps to. A conversation tab
 * learns its Session's Workspace from the workspace registry (by `sessionIds`) and needs one
 * more fact to reach a project — the binding's `nativeWorkspaceRef`/`canonicalAddress`. That
 * fact now rides on each catalogue row as a closed, absent-tolerant `binding` descriptor.
 *
 * Three shapes are tested, and they are deliberately distinct:
 *
 * - **present and well-formed** → decodes to exactly three fields, matched byte-for-byte
 *   against a workspace row (no normalisation, because the Host compares a realpath).
 * - **null + state** → a statement ("no single active binding"), decoded as `null` with
 *   `binding_state` `"none"`/`"multiple"`, never dropped.
 * - **absent** → the key is *not on the decoded object at all*. Not `undefined`, not `null`:
 *   `'binding' in row === false` is what lets a Client render an explicit `unsupported` state
 *   for an older Host instead of confusing "cannot say" with "says there is none".
 * - **present and malformed** → refused loudly. A descriptor is the only thing that decides
 *   which project a tab shows, so a repaired one would silently show the wrong archive.
 *
 * @module adapters/dsh/client/binding-descriptor.test
 */
describe("the active-binding descriptor on an owner catalogue row", () => {
  test("a bound row decodes to the exact three facts a session join needs", () => {
    const [card] = decode(row(DESCRIPTOR));
    expect(card?.binding).toEqual(DESCRIPTOR);
    // Exactly three keys: the descriptor states the claim, not the binding record. A
    // `worldIdentity`/`nativeSessionRef`/`baseline` leak would widen the projection for a
    // reader that has no use for mapping internals.
    expect(Object.keys(card!.binding!).sort()).toEqual(["active", "canonical_address", "native_workspace_ref"]);
  });

  test("the join is an exact match against a workspace row, with no normalisation", () => {
    // This is the derivation the tab runs: `workspaceOfSession(sessionId)` gives a
    // `WorkspaceView { workshopId, path }`, and the project is the row whose descriptor names
    // both. Proven here as the plain predicate the client will use.
    const workspace = { workspaceId: "workspace-1", path: "/home/user/projects/vcup-skills" };
    const cards = decodeProjects({
      ok: true,
      value: { projects: [row(DESCRIPTOR), { ...row(DESCRIPTOR), project_id: "project-other", binding: { ...DESCRIPTOR, native_workspace_ref: "workspace-2" } }] },
    });
    const matches = cards.filter(card => card.binding?.native_workspace_ref === workspace.workspaceId
      && card.binding?.canonical_address === workspace.path);
    expect(matches.map(card => card.project_id)).toEqual(["project-a"]);
    // A trailing slash must not match: the Host compares a canonical realpath, so a client
    // that trimmed or joined one would select a project the Host would not.
    const trimmed = decode(row({ ...DESCRIPTOR, canonical_address: "/home/user/projects/vcup-skills/" }))[0]!;
    expect(trimmed.binding?.canonical_address).toBe("/home/user/projects/vcup-skills/");
    expect(trimmed.binding?.canonical_address).not.toBe(workspace.path);
  });

  test("a row from an older Host decodes with the key absent, not undefined or null", () => {
    // Absence is a first-class case: the client renders an explicit `unsupported` state for a
    // Host that cannot say which workspace a project is bound to. `'binding' in card` is the
    // discriminator, so it must be genuinely missing rather than present-but-empty.
    const [card] = decode(row());
    expect("binding" in card!).toBe(false);
    expect(card?.binding).toBeUndefined();
    // The rest of the row is untouched: absence never degrades the fields that already existed.
    expect(card).toEqual({
      project_id: "project-a", title: "Cache consistency", read_revision: "a".repeat(40),
      authorization_epoch: 3, capabilities: ["read", "write"], paused: false,
    });
    // `binding_id` is still carried and still means exactly what it meant. This change is
    // additive: no existing field's meaning moves.
    const [legacy] = decode({ ...row(), binding_id: "binding-1" });
    expect(legacy?.binding_id).toBe("binding-1");
    expect("binding" in legacy!).toBe(false);
  });

  test("an explicit null is decoded as null: a statement, not silence", () => {
    // The distinction this field now carries. `null` is the Host *saying* "no single active
    // binding"; dropping it to `undefined` (as this decoder used to) made a stated fact
    // indistinguishable from an older Host that cannot speak, so a genuinely unbound project
    // rendered as "this Host cannot say" and the owner's bootstrap path was unreachable.
    const [card] = decode(row(null));
    expect(card?.binding).toBeNull();
    expect("binding" in card!).toBe(true);
    // The discriminator is decoded beside it when present.
    const [none] = decode(row(null, "none"));
    expect(none?.binding).toBeNull();
    expect(none?.binding_state).toBe("none");
    const [several] = decode(row(null, "multiple"));
    expect(several?.binding).toBeNull();
    expect(several?.binding_state).toBe("multiple");
    // `null` without the discriminator is still readable: a Host that states the fact but not its
    // cause. The resolver reads that as "none" (see session-project.test.ts), so no state is
    // invented here.
    const [bare] = decode(row(null));
    expect("binding_state" in bare!).toBe(false);
  });

  test("binding_state is closed and must agree with the binding value beside it", () => {
    // A fourth literal would change *whether a candidate exists*, which is the difference
    // between "no project here" and "cannot attribute one" — refused, never ignored.
    const refused: [unknown, unknown][] = [
      // `"active"` beside a descriptor is the *valid* pairing, so it is not in this list.
      ["none", { ...DESCRIPTOR }],
      ["multiple", { ...DESCRIPTOR }],
      ["active", null],
      ["unknown", null],
      ["", null],
      [7, null],
      // Present without `binding` at all: a shape no Host emits, in either direction.
      ["none", undefined],
    ];
    for (const [state, binding] of refused) {
      expect(() => decode(binding === undefined ? { ...row(), binding_state: state } : row(binding, state)), JSON.stringify([state, binding])).toThrow(ClientFailure);
    }
    expect(decode(row(DESCRIPTOR, "active"))[0]?.binding_state).toBe("active");
  });

  test("one row's malformed descriptor refuses the whole catalogue rather than coercing it", () => {
    // Coercion is the danger: a descriptor with an empty workspace ref, or `active: false`,
    // would still *look* joinable. Refusing the response is the only reading that cannot show
    // the wrong project.
    const malformed: unknown[] = [
      { ...DESCRIPTOR, native_workspace_ref: "" },
      { ...DESCRIPTOR, native_workspace_ref: 7 },
      { native_workspace_ref: "workspace-1", canonical_address: "/x" },
      { ...DESCRIPTOR, canonical_address: "" },
      { ...DESCRIPTOR, canonical_address: null },
      // `active: false` is not a "not bound" signal — the Host omits the descriptor instead.
      { ...DESCRIPTOR, active: false },
      { ...DESCRIPTOR, active: "true" },
      // Closed: Host-internal mapping fields are not part of the published claim.
      { ...DESCRIPTOR, worldIdentity: "host" },
      { ...DESCRIPTOR, nativeSessionRef: "session-1" },
      // A URL is not an address the Host would compare; neither is a bare label.
      "workspace-1",
      [],
      42,
    ];
    for (const binding of malformed) {
      expect(() => decode(row(binding)), JSON.stringify(binding)).toThrow(ClientFailure);
    }
  });

  test("the descriptor decoder is closed on its own, so it cannot be reused loosely", () => {
    expect(decodeBindingDescriptor(DESCRIPTOR)).toEqual(DESCRIPTOR);
    expect(() => decodeBindingDescriptor({ ...DESCRIPTOR, baseline: "tree" })).toThrow(ClientFailure);
    expect(() => decodeBindingDescriptor(null)).toThrow(ClientFailure);
    // The state decoder's own contract: it needs the binding value it is describing, because the
    // two are only trustworthy together.
    expect(decodeBindingState("active", DESCRIPTOR)).toBe("active");
    expect(decodeBindingState("multiple", null)).toBe("multiple");
    expect(() => decodeBindingState("none", DESCRIPTOR)).toThrow(ClientFailure);
    expect(() => decodeBindingState("active", undefined)).toThrow(ClientFailure);
  });

  test("the owner context decodes a catalogue whose rows differ in what they can say", () => {
    // The real coexistence case: one bound project (this Host publishes descriptors) beside an
    // unbound one (no single active binding, so the Host omits the field). Both must decode.
    const owner = decodeOwner({
      ok: true,
      value: {
        capabilities: ["initialize"], root_handles: ["default"], source_handles: [], destination_handles: [],
        current_owner: { kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" },
        projects: [row(DESCRIPTOR), { ...row(), project_id: "project-unbound", title: "Rebuilt" }],
      },
    });
    expect(owner.projects.map(project => [project.project_id, "binding" in project, project.binding_state])).toEqual([
      ["project-a", true, undefined],
      ["project-unbound", false, undefined],
    ]);
    // The third state, alongside them: a project with two active bindings, which states that it
    // cannot be attributed instead of pretending to be unbound.
    const mixed = decodeOwner({
      ok: true,
      value: {
        capabilities: ["initialize"], root_handles: ["default"], source_handles: [], destination_handles: [],
        current_owner: { kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" },
        projects: [{ ...row(DESCRIPTOR, "active") }, { ...row(null, "multiple"), project_id: "project-multi" }, { ...row(), project_id: "project-unbound", binding: null, binding_state: "none" }],
      },
    });
    expect(mixed.projects.map(project => [project.project_id, project.binding, project.binding_state])).toEqual([
      ["project-a", DESCRIPTOR, "active"],
      ["project-multi", null, "multiple"],
      ["project-unbound", null, "none"],
    ]);
  });
});

/**
 * What "the same workspace" means, pinned to the Host's own resolution rule.
 *
 * `store.resolve` matches on `nativeWorkspaceRef` (and `worldIdentity`, which the wire does
 * not carry); `canonicalAddress` is not a join key there. These tests exist so the client
 * cannot quietly disagree with the Host by disambiguating on the path — a disagreement that
 * would show a project the archive then refuses to serve.
 */
describe("joinWorkspace: which project is this Session's workspace", () => {
  const workspace = { workspaceId: "workspace-1", path: "/home/user/projects/vcup-skills" };
  const bound = (id: string, overrides: Record<string, unknown> = {}) => ({ ...row({ ...DESCRIPTOR, ...overrides }), project_id: id });

  test("one project on this workspace joins, and its descriptor is returned with it", () => {
    const projects = decodeProjects({ ok: true, value: { projects: [bound("project-a")] } });
    const join = joinWorkspace(workspace, projects);
    expect(join.kind).toBe("bound");
    if (join.kind !== "bound") return;
    expect(join.project.project_id).toBe("project-a");
    expect(join.binding).toEqual(DESCRIPTOR);
  });

  test("two projects on one native reference are ambiguous even when only one matches the path", () => {
    // The decision under test, and it is the Host's: `store.resolve` matches on
    // `nativeWorkspaceRef`, so this state is `binding_ambiguous` there. A client that picked
    // the path-matching row would disagree with the Host and render a project whose reads then
    // fail. So the same reference on two rows is ambiguity, full stop.
    const projects = decodeProjects({
      ok: true,
      value: { projects: [bound("project-a"), bound("project-b", { canonical_address: "/home/user/other" })] },
    });
    const join = joinWorkspace(workspace, projects);
    expect(join.kind).toBe("ambiguous");
    if (join.kind !== "ambiguous") return;
    expect(join.projects.map(project => project.project_id).sort()).toEqual(["project-a", "project-b"]);
    // The corroborating path is NOT what decided it: the path-matching row is in the list too.
    expect(join.projects.some(project => project.binding?.canonical_address === workspace.path)).toBe(true);
  });

  test("a project on a different native reference is not this Session's project", () => {
    const projects = decodeProjects({ ok: true, value: { projects: [bound("project-other", { native_workspace_ref: "workspace-2" })] } });
    expect(joinWorkspace(workspace, projects)).toEqual({ kind: "unbound" });
  });

  test("a matching path with a different reference does not join: the ref is the identity", () => {
    // The trap this forbids: `canonical_address` alone is never enough, because a path join is
    // exactly what `recon-session` §1c proves unsafe (the Host validates membership by
    // sessionIds, not by cwd).
    const projects = decodeProjects({ ok: true, value: { projects: [bound("project-a", { native_workspace_ref: "workspace-9" })] } });
    expect(joinWorkspace(workspace, projects)).toEqual({ kind: "unbound" });
  });

  test("one unreadable row makes the whole join unsupported rather than unbound", () => {
    // A partially-capable catalogue could hold the real binding in the row that cannot speak,
    // so "unbound" would be a claim this Client cannot support.
    const projects = decodeProjects({ ok: true, value: { projects: [bound("project-a"), { ...row(), project_id: "project-old" }] } });
    expect(joinWorkspace(workspace, projects)).toEqual({ kind: "unsupported" });
  });

  test("no workspace is its own state, distinct from unbound", () => {
    const projects = decodeProjects({ ok: true, value: { projects: [bound("project-a")] } });
    expect(joinWorkspace(undefined, projects)).toEqual({ kind: "no_workspace" });
    // An empty catalogue on a real workspace is "nothing is bound here", not "cannot say".
    expect(joinWorkspace(workspace, [])).toEqual({ kind: "unbound" });
  });

  test("a stated-unbound row lets the join conclude unbound", () => {
    // `binding: null` is a statement, so it must not block a verdict the way silence does.
    const projects = decodeProjects({ ok: true, value: { projects: [{ ...row(), project_id: "project-other", binding: null, binding_state: "none" }] } });
    expect(joinWorkspace(workspace, projects)).toEqual({ kind: "unbound" });
  });

  test("a stated-multiple row makes the join unsupported, never a confident bound", () => {
    // The reviewer's scenario in one call: one clean match plus a project with several active
    // bindings that might name this very workspace. Returning `bound` here would show a project
    // the Host itself refuses with `binding_ambiguous`.
    const projects = decodeProjects({ ok: true, value: { projects: [bound("project-a"), { ...row(null, "multiple"), project_id: "project-b" }] } });
    expect(joinWorkspace(workspace, projects)).toEqual({ kind: "unsupported" });
  });
});
