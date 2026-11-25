/** Browser projection of the owner Remote. No Host paths, actors or credentials are inferred here. */
export type Json = null | boolean | number | string | Json[] | { readonly [key: string]: Json };
export type Fields = Readonly<Record<string, Json>>;
import type { ProjectSummary, ProjectBindingDescriptor, Query, AdminEnvelope, OwnerContext, DeploymentContext, GrantSubjectCandidate, ReplicaCapability, ConfiguredReplica, ActorIdentity } from "../../../modules/ensemble/contracts.ts";
export type { Query, DeploymentContext, GrantSubjectCandidate, ReplicaCapability, ConfiguredReplica, ProjectBindingDescriptor };
export type OwnerRequest = AdminEnvelope;
export type { OwnerContext };
export interface ProjectCard extends ProjectSummary { readonly paused?: boolean; }
export interface Page {
  readonly read_revision: string;
  readonly authorization_epoch: number;
  readonly items: readonly Fields[];
  readonly content?: Json;
  readonly completeness: "complete" | "partial";
  readonly reason?: string;
  readonly next_cursor?: string;
}
export interface Failure {
  readonly code: string;
  readonly message: string;
  readonly current_revision?: string;
}
export class ClientFailure extends Error {
  constructor(readonly failure: Failure) { super(failure.message); }
}
export interface WatchHandle extends AsyncIterable<unknown> { dispose(): void; }
/** One deployment-declared network replica destination, as the Host may tell a browser. */
export interface ReplicaDestination {
  /** The name to send back as `choose.destinationKey`. */
  readonly key: string;
  /** The remote identity the user later confirms as `expected_remote_identity`. */
  readonly identity: string;
}
export interface ArchiveRemote {
  projects(request: Fields): Promise<unknown>;
  query(request: Fields): Promise<unknown>;
  manage(request: Fields): Promise<unknown>;
  choose(request: Fields): Promise<unknown>;
  approve(request: Fields): Promise<unknown>;
  environment(request: Fields): Promise<unknown>;
  /** Declared replica destinations: `key`/`identity` only — never a URL or a credential. */
  destinations(request: Fields): Promise<unknown>;
  watch(request: Fields, signal?: AbortSignal): WatchHandle;
}
export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function invalid(): never { throw new ClientFailure({ code: "invalid_response", message: "The archive returned an invalid response." }); }
export function text(value: unknown): string | undefined { return typeof value === "string" ? value : undefined; }
/** Bound wire input before it can become render props. No implicit HTML, URL, or object evaluation. */
export function json(value: unknown, depth = 0): Json {
  if (depth > 24) return invalid();
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.length <= 2_000_000) return value;
  if (Array.isArray(value) && value.length <= 1000) return value.map(item => json(item, depth + 1));
  if (record(value) && Object.keys(value).length <= 200) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, json(item, depth + 1)]));
  return invalid();
}
/** Unwrap the native gateway result and the domain refusal separately. */
export function unwrap(value: unknown): Record<string, unknown> {
  if (!record(value)) return invalid();
  if (value.ok === false || value.status === "refused" || value.status === "error") {
    const error = record(value.error) ? value.error : value;
    throw new ClientFailure({ code: text(error.code) ?? "not_authorized", message: text(error.message) ?? text(error.reason) ?? "The request was refused.", ...(typeof error.current_revision === "string" ? { current_revision: error.current_revision } : {}) });
  }
  if (value.ok === true && "value" in value) return unwrap(value.value);
  return value;
}
/**
 * Decode one project row's active-binding descriptor, closed.
 *
 * This is the field that makes the session join answerable at all: with it, a Client that
 * already knows its Session's `WorkspaceView` (by `sessionIds`) can test
 * `native_workspace_ref === workspace.workspaceId` and `canonical_address === workspace.path`
 * instead of guessing from a title or a path it was never given.
 *
 * The rules, each of which would otherwise become a wrong project in a tab:
 *
 * 1. **Exactly three keys.** A descriptor is a claim about one binding, not a copy of the
 *    binding record. An extra key — `worldIdentity`, `nativeSessionRef`, `baseline` — means
 *    the two sides disagree about how much Host-internal mapping is published, and the
 *    Client cannot guess which reading the Host will stand behind.
 * 2. **Both identifiers non-empty strings.** A descriptor missing either cannot be matched
 *    against a workspace, so accepting it would produce a row that looks joinable and never
 *    joins. Refuse the row instead of repairing it.
 * 3. **`active` must be the literal `true`.** The Host sends `null` — not a descriptor — when
 *    no *single* binding is active, so a present descriptor already asserts "active".
 *    Accepting `false` would create a fourth state — a descriptor that describes a binding
 *    the Host just said does not map anything — and would tempt a caller to attribute the
 *    project anyway. `null`, not `false`, is how "no single binding" is said.
 * 4. No trimming or normalisation. These are opaque host-scoped identifiers and a realpath
 *    address that the Host compares byte-for-byte; "normalising" one would make it match
 *    nothing.
 *
 * **Known limitation, stated rather than implied: this decode cannot check who issued
 * `native_workspace_ref`.** The wire carries no host or authority claim beside the id, so a
 * workspace id minted by a different Host is indistinguishable here from this Host's own.
 * The descriptor is trustworthy only because it arrived over this Host's authenticated owner
 * Remote — a property of the transport, not of this function — and inventing a check the
 * payload cannot support would be worse than saying so. `worldIdentity` is deliberately
 * absent from the projection, so this decoder neither sees nor compares execution worlds;
 * see `joinWorkspace` for what that costs the join.
 * @param value - the `binding` field of one catalogue row.
 * @returns the decoded descriptor.
 */
export function decodeBindingDescriptor(value: unknown): ProjectBindingDescriptor {
  if (!record(value)) return invalid();
  for (const key of Object.keys(value)) if (!["native_workspace_ref", "canonical_address", "active"].includes(key)) return invalid();
  const nativeWorkspaceRef = text(value.native_workspace_ref), canonicalAddress = text(value.canonical_address);
  if (nativeWorkspaceRef === undefined || nativeWorkspaceRef === "") return invalid();
  if (canonicalAddress === undefined || canonicalAddress === "") return invalid();
  if (value.active !== true) return invalid();
  return { native_workspace_ref: nativeWorkspaceRef, canonical_address: canonicalAddress, active: true };
}

export function decodeProjects(response: unknown): readonly ProjectCard[] {
  const value = unwrap(response);
  if (!Array.isArray(value.projects) || value.projects.length > 1000) return invalid();
  const seen = new Set<string>();
  return value.projects.map(item => {
    if (!record(item) || typeof item.project_id !== "string" || !item.project_id || seen.has(item.project_id)
      || typeof item.title !== "string" || typeof item.read_revision !== "string" || !item.read_revision
      || !Number.isSafeInteger(item.authorization_epoch) || Number(item.authorization_epoch) < 0
      || !Array.isArray(item.capabilities) || !item.capabilities.every(cap => typeof cap === "string")) return invalid();
    // `binding_id` has been on the wire since the catalogue existed, but this decoder dropped it,
    // so no browser could ever see it although every row carried it. A row that cannot be
    // attributed is useless for the session join, so it is carried through — validated closed
    // when present, and left **off** the decoded object when absent, exactly like `binding`.
    // Absence is normal: an unbound project has no active binding to name.
    if (item.binding_id !== undefined && (typeof item.binding_id !== "string" || item.binding_id === "")) return invalid();
    seen.add(item.project_id);
    return { project_id: item.project_id, title: item.title, read_revision: item.read_revision,
      authorization_epoch: Number(item.authorization_epoch), capabilities: [...item.capabilities], paused: item.paused === true,
      ...(item.binding_id === undefined ? {} : { binding_id: item.binding_id }),
      // Three states, and they are three different facts — collapsing any two is the bug:
      //   - **descriptor**      → this project's one active binding names that Workspace.
      //   - **literal `null`**  → the Host *states* it has no single active binding. This is a
      //                           statement ("none here"), so the join may conclude `unbound`
      //                           instead of pleading an old Host. It is decoded as `null`, not
      //                           dropped to `undefined`: a caller must be able to tell a
      //                           statement from silence.
      //   - **key absent**      → a Host older than the field: it *cannot say*. Only this is
      //                           `unsupported`, and the key is left off the decoded object
      //                           rather than set to `undefined`.
      //
      // The asymmetry with a **malformed** value is deliberate: absent is the ordinary state
      // of an older Host and never fails, while malformed fails the whole catalogue, because
      // it means this Host is corrupt rather than old. Downgrading corrupt to absent would
      // hide a real Host fault behind an "older Host" message, and repairing the row here
      // would point a tab at a project this Host never named.
      ...(item.binding === undefined ? {} : { binding: item.binding === null ? null : decodeBindingDescriptor(item.binding) }),
      // The discriminator that keeps `binding: null` from being ambiguous between "none" and
      // "several". Closed and consistent with `binding`, because the two together decide
      // whether a project is a candidate this Client cannot attribute:
      //   - `"active"` must carry the descriptor, `"none"`/`"multiple"` must carry `null`;
      //   - present without `binding` is a shape no Host emits, so it is refused rather than
      //     guessed at;
      //   - absent is allowed beside `null` (a Host that states "no single binding" without
      //     the discriminator yet); the resolver then reads `null` as `"none"`.
      ...(item.binding_state === undefined ? {} : { binding_state: decodeBindingState(item.binding_state, item.binding) }) };
  });
}
/**
 * Decode `binding_state`, closed and consistent with the `binding` value beside it.
 *
 * A fourth state would change *whether a candidate exists* — the difference between a tab
 * saying "no project of this session's" and "this Host cannot attribute one" — so an unknown
 * literal is refused rather than ignored, and a state that contradicts its `binding` value is
 * refused rather than reconciled.
 * @param value - the `binding_state` field of one catalogue row.
 * @param binding - the raw `binding` value from the same row, for the consistency check.
 * @returns the decoded state.
 */
export function decodeBindingState(value: unknown, binding: unknown): "active" | "none" | "multiple" {
  if (binding === undefined) return invalid();
  if (value === "active") { if (binding === null) return invalid(); return "active"; }
  if (value === "none" || value === "multiple") { if (binding !== null) return invalid(); return value; }
  return invalid();
}
/**
 * The workspace facts the join needs, as the native registry reports them.
 *
 * Structural rather than an import: this module is dependency-free browser code, and the
 * registry's `WorkspaceView` arrives from another plugin's service.
 */
export interface JoinWorkspace {
  readonly workspaceId: string;
  readonly path: string;
}
/**
 * The catalogue row bound to a Session's Workspace, or the reason the join cannot name one.
 *
 * **What counts as "the same workspace", decided from the Host's own rule rather than
 * invented here.** `store.resolve` matches a binding on
 * `worldIdentity === workspace.worldIdentity && nativeWorkspaceRef === workspace.nativeWorkspaceRef`
 * — the native workspace reference is the *identity*; `canonicalAddress` is never a join key
 * there. So this joins on `native_workspace_ref` alone and returns `ambiguous` when more than
 * one project names that reference, **even if only one of them also matches the path**.
 * Disambiguating by `canonical_address` would answer a question the Host refuses to answer:
 * it would report `binding_ambiguous` for the same state, so a client that picked the
 * path-matching row would silently show a project the archive will not serve. Two rows on one
 * reference is ambiguity, and the tab has to say so.
 *
 * `canonical_address` is therefore corroboration and display, not a discriminator: callers may
 * use it to show *where* a project is bound, and must not use it to choose *which* project.
 *
 * `worldIdentity` is not projected on the wire, so `world_unknown` cannot be distinguished
 * from a same-world match. The authenticated owner Remote makes the archive and the workspace
 * registry the same Host, but that is a transport fact, not something this function checked —
 * hence the explicit `unsupported`/absence handling below rather than a silent assumption.
 * @param workspace - the row the native registry attributed to the Session, or `undefined`
 *   when the Session is in no workspace.
 * @param projects - the decoded owner catalogue.
 * @returns a discriminated result; only `bound` names a project.
 */
export type WorkspaceJoin =
  | { readonly kind: "bound"; readonly project: ProjectCard; readonly binding: ProjectBindingDescriptor }
  /** No Session workspace, so there is nothing to join. */
  | { readonly kind: "no_workspace" }
  /**
   * At least one row cannot be dismissed: a pre-descriptor row (`binding` absent) says
   * nothing, and a `binding_state: "multiple"` row says it has several active bindings but
   * not which Workspaces they name. Either could be this workspace's project.
   */
  | { readonly kind: "unsupported" }
  /** Every row spoke, and no project names this workspace. */
  | { readonly kind: "unbound" }
  /** More than one project names this workspace: the Host would answer `binding_ambiguous`. */
  | { readonly kind: "ambiguous"; readonly projects: readonly ProjectCard[] };

export function joinWorkspace(workspace: JoinWorkspace | undefined, projects: readonly ProjectCard[]): WorkspaceJoin {
  if (workspace === undefined) return { kind: "no_workspace" };
  // `unsupported` is reported before any match on purpose. A partially-capable catalogue could
  // contain the real binding in a row that cannot speak (absent = an older Host) or in a row
  // that says "several bindings" without naming their workspaces, so a `bound` or `unbound`
  // verdict drawn from the other rows would be a claim this Client is not entitled to make.
  // `binding: null` is *not* such a row: it is a statement ("no single active binding"), and
  // only that statement can support `unbound`/`bound` here.
  if (projects.some(project => project.binding === undefined || project.binding_state === "multiple")) return { kind: "unsupported" };
  const matches = projects.filter(project => project.binding?.native_workspace_ref === workspace.workspaceId);
  if (matches.length === 0) return { kind: "unbound" };
  if (matches.length > 1) return { kind: "ambiguous", projects: matches };
  return { kind: "bound", project: matches[0]!, binding: matches[0]!.binding! };
}

/** The authenticated owner's own subject, as the Host reports it on the owner catalogue. */
export interface CurrentOwner {
  readonly kind: "owner";
  readonly ownerId: string;
  readonly hostAuthorityId: string;
}

export function decodeOwner(response: unknown): OwnerContext {
  const value = unwrap(response);
  for (const key of ["capabilities", "root_handles", "source_handles", "destination_handles"] as const) {
    if (!Array.isArray(value[key]) || value[key].length > 1000 || !value[key].every(item => typeof item === "string")) return invalid();
  }
  // The Host reports who the authenticated caller is. It is the only legitimate source for
  // a grant subject: the Host derives it from the trusted connection, never from a request
  // payload, so the Client must not invent one or accept one from another source.
  //
  // Decoded closed and strict. `kind` must be exactly "owner" — this endpoint is
  // owner-guarded, so a session subject arriving here would mean the guard failed, and
  // silently accepting it would build a grant for the wrong actor.
  const subject = value.current_owner;
  if (!record(subject)) return invalid();
  // Closed, like the Host's own decoders: reject unknown keys instead of ignoring them.
  // An extra field is not harmless here — it could carry something the Host never put on
  // this projection, and the Client can only safely act on the three fields the contract
  // names. There is no backward-compatibility case to weigh: the Host emits exactly these
  // three, so anything else means one side is not speaking the settled contract.
  for (const key of Object.keys(subject)) if (!["kind", "ownerId", "hostAuthorityId"].includes(key)) return invalid();
  if (subject.kind !== "owner") return invalid();
  if (typeof subject.ownerId !== "string" || subject.ownerId === "") return invalid();
  if (typeof subject.hostAuthorityId !== "string" || subject.hostAuthorityId === "") return invalid();
  const current_owner: CurrentOwner = { kind: "owner", ownerId: subject.ownerId, hostAuthorityId: subject.hostAuthorityId };
  return { capabilities: value.capabilities as string[], root_handles: value.root_handles as string[], source_handles: value.source_handles as string[], destination_handles: value.destination_handles as string[], current_owner, projects: decodeProjects(value),
    // Absent means "this Host does not project it", and every other read the page
    // needs still works — so absence is not a decode failure. Presence, though, is
    // decoded closed: a `deployment` a Client cannot fully trust must fail loudly
    // rather than be half-used, because the only consumer fills a form field that
    // the Host then *enforces* on bind.
    ...(value.deployment === undefined ? {} : { deployment: decodeDeployment(value.deployment) }),
    // Same compatibility rule as `deployment`: absent is allowed (an older Host),
    // but present is decoded closed. The empty list and an absent list are kept
    // distinct, because one means "this Host says there are none" and the other
    // means "this Host cannot say" — and the UI must explain a different thing.
    ...(value.grant_subjects === undefined ? {} : { grant_subjects: decodeGrantSubjects(value.grant_subjects) }),
    ...(value.grant_subjects_reason === undefined ? {} : { grant_subjects_reason: decodeReason(value.grant_subjects_reason) }),
    // Same compatibility rule as `deployment`: an older Host omits it and every other read
    // still works, but a present value is decoded closed. An absent list means "this Host
    // cannot say", which is a different statement from "this Host says there are none".
    ...(value.replica_handles === undefined ? {} : { replica_handles: decodeReplicaHandles(value.replica_handles) }),
    ...(value.replica_handles_reason === undefined ? {} : { replica_handles_reason: decodeReason(value.replica_handles_reason) }),
    // Configured replicas are a different list from capabilities: these already exist and are
    // addressed by id. Absence means an older Host; presence is decoded closed.
    ...(value.replicas === undefined ? {} : { replicas: decodeReplicas(value.replicas) }),
    ...(value.replicas_reason === undefined ? {} : { replicas_reason: decodeReason(value.replicas_reason) }),
    // `restore`/`plan_maintenance` take a kind-"backup" handle, which no other list carried.
    // Absent means an older Host; present is decoded closed like the other handle arrays.
    ...(value.backup_handles === undefined ? {} : { backup_handles: decodeHandles(value.backup_handles) }),
    ...(value.backup_handles_reason === undefined ? {} : { backup_handles_reason: decodeReason(value.backup_handles_reason) }) };
}

/**
 * Decode the grant-subject candidates, closed.
 *
 * A candidate is only a **name the owner may submit**. Granting still goes through
 * the Host's own policy check, so a wrong entry here cannot authorize anything — but
 * a *malformed* entry could still make the UI submit a subject that matches nobody
 * (`sameActor` compares `sessionId` and `rootSessionId` as a pair), which is a silent
 * no-op grant. So the decode refuses the whole list rather than repairing a row:
 * partially-trusted identity data is worse here than no data.
 * @param value - the `grant_subjects` field of an owner response.
 * @returns the validated candidates, in the Host's order.
 */
export function decodeGrantSubjects(value: unknown): readonly GrantSubjectCandidate[] {
  if (!Array.isArray(value) || value.length > 256) return invalid();
  const seen = new Set<string>();
  return value.map(item => {
    if (!record(item)) return invalid();
    for (const key of Object.keys(item)) if (!["kind", "sessionId", "rootSessionId", "name", "activity", "depth"].includes(key)) return invalid();
    if (item.kind !== "session") return invalid();
    const sessionId = text(item.sessionId), rootSessionId = text(item.rootSessionId);
    if (sessionId === undefined || sessionId === "" || rootSessionId === undefined || rootSessionId === "") return invalid();
    // A repeated session would render twice and could be granted twice under one
    // label; there is no correct way to choose between the rows.
    if (seen.has(sessionId)) return invalid();
    seen.add(sessionId);
    if (item.name !== undefined && (typeof item.name !== "string" || item.name.trim() === "")) return invalid();
    if (item.activity !== undefined && item.activity !== "running" && item.activity !== "inactive") return invalid();
    if (item.depth !== undefined && (!Number.isSafeInteger(item.depth) || Number(item.depth) < 0)) return invalid();
    return {
      kind: "session" as const, sessionId, rootSessionId,
      ...(item.name === undefined ? {} : { name: item.name as string }),
      ...(item.activity === undefined ? {} : { activity: item.activity as "running" | "inactive" }),
      ...(item.depth === undefined ? {} : { depth: Number(item.depth) }),
    };
  });
}

/** A bounded, non-empty advisory string. */
function decodeReason(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > 2000) return invalid();
  return value;
}

/**
 * Decode the bindable replica capabilities, closed.
 *
 * A handle here is a **capability the Host already granted**, so the decode is strict on
 * every field that feeds `configure_replica`: a row whose `deployment_key` or `identity`
 * were repaired by this side would let the UI submit a binding the authorizer never
 * covered. A wrong row is worse than no row, so one bad entry refuses the whole list.
 * @param value - the `replica_handles` field of an owner response.
 * @returns the validated capabilities, in the Host's order.
 */
export function decodeReplicaHandles(value: unknown): readonly ReplicaCapability[] {
  if (!Array.isArray(value) || value.length > 256) return invalid();
  const seen = new Set<string>();
  const shared = ["handle", "kind", "world", "expires_at", "label", "target", "identity"];
  return value.map(item => {
    if (!record(item)) return invalid();
    // The two shapes accept different keys: `deployment_key` belongs to the network arm only,
    // so a file row carrying one is refused rather than quietly reinterpreted as network.
    const network = item.target === "network";
    if (!network && item.target !== "file") return invalid();
    const allowed = network ? [...shared, "deployment_key"] : shared;
    for (const key of Object.keys(item)) if (!allowed.includes(key)) return invalid();
    if (item.kind !== "replica") return invalid();
    const handle = text(item.handle), world = text(item.world), label = text(item.label), identity = text(item.identity);
    if (handle === undefined || handle === "") return invalid();
    if (world === undefined || world === "") return invalid();
    if (label === undefined || label === "") return invalid();
    if (identity === undefined || identity === "") return invalid();
    // A repeated handle would render twice and could be bound twice under one label.
    if (seen.has(handle)) return invalid();
    seen.add(handle);
    if (item.expires_at !== undefined && (!Number.isSafeInteger(item.expires_at) || Number(item.expires_at) < 0)) return invalid();
    const base = {
      handle, kind: "replica" as const, world, label, identity,
      ...(item.expires_at === undefined ? {} : { expires_at: Number(item.expires_at) }),
    };
    if (!network) return { ...base, target: "file" as const };
    // A network capability is only bindable through a declared key, so an empty one is a
    // malformed row, not a file replica in disguise.
    const deploymentKey = text(item.deployment_key);
    if (deploymentKey === undefined || deploymentKey === "") return invalid();
    return { ...base, target: "network" as const, deployment_key: deploymentKey };
  });
}

/**
 * Decode an opaque handle list, closed.
 *
 * A handle is the only thing a caller sends back, so the shape is narrow on purpose: a
 * non-empty string, no duplicates. Anything else is a row the UI could not submit, and
 * accepting it would surface a choice the backend then refuses.
 * @param value - the handle array.
 * @returns the validated handles, in the Host's order.
 */
export function decodeHandles(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length > 256) return invalid();
  const seen = new Set<string>();
  return value.map(item => {
    if (typeof item !== "string" || item === "") return invalid();
    if (seen.has(item)) return invalid();
    seen.add(item);
    return item;
  });
}

/**
 * Decode already-configured replicas, closed.
 *
 * These already exist and are addressed by `id`, so `id` and `state` are required while the
 * capability-derived fields stay optional: a destination handle expires, and pretending the
 * label was always available would either invent one or drop a real record.
 * @param value - the `replicas` field of an owner response.
 * @returns the validated records, in the Host's order.
 */
export function decodeReplicas(value: unknown): readonly ConfiguredReplica[] {
  if (!Array.isArray(value) || value.length > 256) return invalid();
  const seen = new Set<string>();
  return value.map(item => {
    if (!record(item)) return invalid();
    for (const key of Object.keys(item)) {
      if (!["project_id", "id", "state", "expected_revision", "last_local_revision", "label", "target", "identity"].includes(key)) return invalid();
    }
    // The project is what makes an id meaningful: without it the UI cannot tell whether this
    // replica belongs to the form it is showing, so it is required rather than defaulted.
    const projectId = text(item.project_id);
    if (projectId === undefined || projectId === "") return invalid();
    const id = text(item.id);
    if (id === undefined || id === "") return invalid();
    // Uniqueness is per project, not global: two archives may legitimately hold the same id,
    // and rejecting that would drop a valid row from a different project.
    const identity = `${projectId}\u0000${id}`;
    if (seen.has(identity)) return invalid();
    seen.add(identity);
    if (item.state !== "configured" && item.state !== "pushed" && item.state !== "unknown") return invalid();
    for (const key of ["expected_revision", "last_local_revision", "label", "identity"] as const) {
      const field = item[key];
      if (field !== undefined && (typeof field !== "string" || field === "")) return invalid();
    }
    if (item.target !== undefined && item.target !== "network" && item.target !== "file") return invalid();
    // A target without the identity it implies, or a label without a target, is a half-row the
    // UI would have to guess at: refuse rather than render something misleading.
    if (item.target === undefined && (item.identity !== undefined || item.label !== undefined)) return invalid();
    if (item.target !== undefined && item.identity === undefined) return invalid();
    return {
      project_id: projectId, id, state: item.state,
      ...(item.expected_revision === undefined ? {} : { expected_revision: item.expected_revision as string }),
      ...(item.last_local_revision === undefined ? {} : { last_local_revision: item.last_local_revision as string }),
      ...(item.label === undefined ? {} : { label: item.label as string }),
      ...(item.target === undefined ? {} : { target: item.target as "network" | "file" }),
      ...(item.identity === undefined ? {} : { identity: item.identity as string }),
    };
  });
}

/**
 * The subjects a grant form may offer: the authenticated owner itself, plus every
 * session the Host listed.
 *
 * The owner entry is **not** a default the caller may assume — it is derived from
 * `current_owner`, which the Host computed from the connection. Nothing here accepts
 * a caller-supplied identity, and nothing here grants anything: the objects returned
 * are exactly the `ActorIdentity` values a `GrantRequest.subject` needs, so the UI
 * submits a shape the backend already validates.
 *
 * `owner` is always first, because granting the owner itself is the ordinary first
 * run and must not require scrolling past sessions. Sessions keep the Host's order,
 * which is stable (see `grantSubjectView`).
 * @param owner - a decoded owner context, or `undefined` when there is none.
 * @returns the selectable subjects and, when there are no sessions, why.
 */
export function grantSubjects(owner: Pick<OwnerContext, "current_owner" | "grant_subjects" | "grant_subjects_reason"> | undefined): {
  readonly subjects: readonly ActorIdentity[];
  readonly reason?: string;
} {
  if (owner === undefined) return { subjects: [], reason: "the Host has not reported an owner context yet" };
  const subjects: ActorIdentity[] = [{ kind: "owner", ownerId: owner.current_owner.ownerId, hostAuthorityId: owner.current_owner.hostAuthorityId }];
  for (const candidate of owner.grant_subjects ?? []) {
    subjects.push({ kind: "session", sessionId: candidate.sessionId, rootSessionId: candidate.rootSessionId });
  }
  // The reason explains the *sessions*, so it is only surfaced when there are none:
  // with candidates present an old message would be stale noise.
  const sessions = owner.grant_subjects ?? [];
  return { subjects, ...(sessions.length > 0 ? {} : { reason: owner.grant_subjects_reason ?? "this Host lists no Session that can be named as a grant subject" }) };
}

/** What the Client may say about the deployment's source world, with no default. */
export type DeploymentSourceWorld =
  | { readonly available: true; readonly sourceWorld: string }
  | { readonly available: false; readonly reason: string };

/**
 * Decode the deployment projection, closed.
 *
 * The rules, each of which would otherwise become a wrong world in a form:
 *
 * 1. Only the two names the contract defines. An extra key is not silently
 *    ignored — it means the two sides disagree about the contract, and the Client
 *    cannot guess which one the Host will enforce.
 * 2. Every present field is a string and non-empty **after trimming**: a
 *    whitespace-only world is not a world, and treating it as one would produce a
 *    form that submits and is then refused by the Host for no visible reason.
 * 3. `sourceWorld` is required, `archiveWorld` optional. That asymmetry is
 *    compatibility, not precedence: a Host built before `archiveWorld` existed must
 *    keep decoding, while `archiveWorld` alone is refused because the initialize
 *    path depends on the source world.
 * 4. No trimming/normalisation of either value. They are opaque labels that must be
 *    sent back byte-identical to what the deployment declared.
 * @param value - the `deployment` field of an owner response.
 * @returns the decoded projection.
 */
export function decodeDeployment(value: unknown): DeploymentContext {
  if (!record(value)) return invalid();
  for (const key of Object.keys(value)) if (key !== "sourceWorld" && key !== "archiveWorld") return invalid();
  if (typeof value.sourceWorld !== "string" || value.sourceWorld.trim() === "") return invalid();
  // Two legal shapes only, and the reason is compatibility rather than leniency:
  // a Host built before this field existed projects `sourceWorld` alone, and its
  // read views must keep working. `archiveWorld` is validated whenever it is
  // present, and a payload that carries it *without* `sourceWorld` is refused —
  // that shape would let a caller reach archive kinds while the source world the
  // initialize path depends on is missing.
  if (value.archiveWorld === undefined) return { sourceWorld: value.sourceWorld };
  if (typeof value.archiveWorld !== "string" || value.archiveWorld.trim() === "") return invalid();
  return { sourceWorld: value.sourceWorld, archiveWorld: value.archiveWorld };
}

/**
 * The execution world a location of this kind must be selected in, or why the
 * Client cannot offer one.
 *
 * This is the whole fix for "the location form has an empty world box": the value
 * is a deployment fact, and for archive kinds it is a *different* fact from the
 * source world. Copying `sourceWorld` into an archive selection is what a user had
 * to do before — it succeeds only when a deployment happens to declare both labels
 * the same, and is refused otherwise.
 *
 * The mapping follows the authorizer exactly (`native/locations.ts`): `source`
 * resolves in the source world, every archive-side kind resolves in the Host-local
 * world. There is deliberately no fallback between them, and `replica` is absent:
 * a network replica is named by a deployment destination key rather than a world,
 * and inventing one here would be a guess about a rule that is under separate
 * review.
 * @param owner - a decoded owner context, or `undefined` when there is none.
 * @param kind - the location kind being selected.
 * @returns the trusted world to send, or the reason none may be sent.
 */
export function locationWorld(
  owner: Pick<OwnerContext, "deployment"> | undefined,
  kind: "source" | "destination" | "backup",
): { readonly available: true; readonly world: string } | { readonly available: false; readonly reason: string } {
  if (owner === undefined) return { available: false, reason: "the Host has not reported an owner context yet" };
  const deployment = owner.deployment;
  if (deployment === undefined) return { available: false, reason: "this Host does not report the deployment's execution worlds, so this client cannot fill a location" };
  if (kind === "source") return { available: true, world: deployment.sourceWorld };
  if (deployment.archiveWorld === undefined) {
    return {
      available: false,
      reason: `this Host does not report the Host-local execution world, so an archive-side location (${kind}) cannot be selected from this client; the source world is a different world and is never substituted for it`,
    };
  }
  return { available: true, world: deployment.archiveWorld };
}

/**
 * What the Client is allowed to say about the deployment's source world.
 *
 * A discriminated result instead of `string | undefined`, because the two cases
 * call for opposite behaviour and a bare `undefined` invites `?? "host"`:
 *
 * - `available: true` — fill the world from the deployment, read-only.
 * - `available: false` — the Client **cannot** initialize: there is no honest value
 *   to put in the descriptor, and a typed one would be the user guessing at a
 *   deployment fact. The reason is shown as-is.
 *
 * There is deliberately no default here. A world name is a deployment fact; a
 * client-side constant would be a fabricated configuration that the Host then
 * refuses (or worse, accepts) on the user's behalf.
 * @param owner - a decoded owner context, or `undefined` when there is none.
 * @returns the trusted value, or the reason it is unavailable.
 */
export function deploymentSourceWorld(owner: Pick<OwnerContext, "deployment"> | undefined): DeploymentSourceWorld {
  if (owner === undefined) return { available: false, reason: "the Host has not reported an owner context yet" };
  const deployment = owner.deployment;
  if (deployment === undefined) return { available: false, reason: "this Host does not report the deployment's source world, so this client cannot fill the source location; initialize it from a Host that does" };
  return { available: true, sourceWorld: deployment.sourceWorld };
}
export function decodePage(response: unknown): Page {
  const value = unwrap(response);
  if (typeof value.read_revision !== "string" || !value.read_revision || !Number.isSafeInteger(value.authorization_epoch)
    || Number(value.authorization_epoch) < 0 || !["complete", "partial"].includes(String(value.completeness))) return invalid();
  if (value.next_cursor !== undefined && (typeof value.next_cursor !== "string" || !value.next_cursor)) return invalid();
  const items = value.items === undefined ? [] : value.items;
  if (!Array.isArray(items) || items.length > 100 || !items.every(record)) return invalid();
  return { read_revision: value.read_revision, authorization_epoch: Number(value.authorization_epoch), items: items.map(item => json(item) as Fields),
    ...(value.content !== undefined ? { content: json(value.content) } : {}), completeness: value.completeness as Page["completeness"],
    ...(typeof value.partial_reason === "string" ? { reason: value.partial_reason } : {}), ...(typeof value.next_cursor === "string" ? { next_cursor: value.next_cursor } : {}) };
}
export function failureOf(error: unknown): Failure {
  return error instanceof ClientFailure ? error.failure : { code: "connection_lost", message: "The connection was interrupted. Reconnect and read the operation receipt before retrying a write." };
}
/**
 * Decode the declared replica destinations.
 *
 * Only `key` and `identity` are accepted and only those are returned: a URL or a
 * credential reference in a browser payload would be a deployment fact leak, so a
 * row carrying extra fields is refused rather than trimmed. The list is bounded so
 * a large deployment cannot blow up the page.
 * @param response - the Host's answer to `destinations({})`.
 * @returns the destinations, in the Host's order.
 */
/**
 * Strip every `ok`/`value` envelope from a response, however many layers the transport adds.
 *
 * This is the *only* thing that may be peeled. `unwrap` cannot be used here because it is
 * object-shaped by contract — it returns a record and rejects anything else, while this
 * method's business value **is an array** — and rewriting `unwrap` to return arrays would
 * change what every other decoder is allowed to receive.
 *
 * Why a loop and not one step: `decodeProjects`/`decodeOwner`/… all call the recursive
 * `unwrap`, so they tolerate any envelope depth; this decoder peeled exactly one layer by
 * hand. A response that arrived with two layers therefore decoded fine for `projects` and
 * threw `invalid_response` for `destinations` on the same Host — a real, shipped
 * divergence, not a hypothetical one. Peeling symmetrically removes the asymmetry.
 *
 * The frame itself (`{type: "server-response", rpcId, result}`) is deliberately **not**
 * unwrapped here: the Remote adapter hands this function the `result` value, and peeling a
 * layer this function was never given would be widening the contract on a guess.
 * @param value - the Remote's answer, possibly wrapped in one or more `ok`/`value` envelopes.
 * @returns the innermost business value.
 */
function deepValue(value: unknown): unknown {
  let cursor = value;
  for (let depth = 0; depth < 8; depth += 1) {
    if (!record(cursor)) return cursor;
    if (cursor.ok === false || cursor.status === "refused" || cursor.status === "error") {
      const error = record(cursor.error) ? cursor.error : cursor;
      throw new ClientFailure({ code: text(error.code) ?? "not_authorized", message: text(error.message) ?? "The request was refused." });
    }
    if (cursor.ok === true && "value" in cursor) { cursor = cursor.value; continue; }
    return cursor;
  }
  return invalid();
}

export function decodeDestinations(response: unknown): readonly ReplicaDestination[] {
  // Both the envelope depth and the two legitimate value shapes are handled here: a plain
  // array, or `{destinations: [...]}`. A refusal inside any envelope layer still surfaces as
  // its own `error.code`, so `storage_unavailable` keeps meaning "this Host declares no
  // destinations" and is never confused with a malformed answer.
  const value = deepValue(response);
  const rows = Array.isArray(value) ? value : record(value) && Array.isArray(value.destinations) ? value.destinations : invalid();
  if (rows.length > 100) return invalid();
  const seen = new Set<string>();
  return rows.map(item => {
    if (!record(item)) return invalid();
    for (const key of Object.keys(item)) if (!["key", "identity"].includes(key)) return invalid();
    const key = text(item.key), identity = text(item.identity);
    if (key === undefined || key === "" || identity === undefined || identity === "" || seen.has(key)) return invalid();
    seen.add(key);
    return { key, identity };
  });
}
