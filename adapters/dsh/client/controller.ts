import { ClientFailure, decodeDestinations, decodePage, decodeOwner, failureOf, json, record, unwrap, type ArchiveRemote, type WatchHandle, type Failure, type Fields, type Page, type ProjectCard, type Query, type OwnerContext } from "./protocol.ts";
import type { ActorIdentity } from "../../../modules/ensemble/contracts.ts";

export type View = "work" | "materials" | "reading" | "lessons" | "history" | "projects" | "maintenance";
/**
 * Where the operation-recovery state machine is.
 *
 * `awaiting` — the outcome is unknown and the key is held; nothing may be written.
 * `revalidating` — re-establishing the current owner/session/project before reading.
 * `denied` — the Host refuses current access; the key is *kept* so a later revalidation
 *   (after refreshing or selecting a project) can still settle the operation.
 * `settled` — the Host's receipt was read under current authority and is authoritative.
 */
export type RecoveryPhase = "awaiting" | "revalidating" | "denied" | "settled";
export interface Preview {
  readonly request: Fields;
  readonly project_id: string;
  readonly authorization_epoch: number;
  readonly revision: string;
}
/** The archive identity a backup records and a restore candidate preserves. */
export interface HistoryIdentity {
  readonly archiveId: string;
  readonly head: string;
  readonly format: string;
  readonly renderer: string;
}
/**
 * The Host's own verified backup description (`ensemble-backup/v1`).
 *
 * This is what `history.backup` returns on success — **not** a `Receipt`. It names
 * the archive identity, the backed-up revision, the bundle bytes and the refs the
 * bundle carries, so a reader can verify the published directory without trusting a
 * commit id the operation never had.
 */
export interface BackupManifest {
  readonly format: "ensemble-backup/v1";
  readonly identity: HistoryIdentity;
  readonly bundle: { readonly digest: string; readonly bytes: number };
  readonly refs: Readonly<Record<string, string>>;
  readonly externalDependencies: readonly string[];
  readonly completeness: "complete";
}
/**
 * A read-only quarantine candidate unpacked by `history.restore`.
 *
 * `readOnly` is the literal `true` because the Host never returns a writable one
 * from `restore`: activation is a separate, owner-approved action.
 */
export interface QuarantineCandidate {
  readonly id: string;
  readonly identity: HistoryIdentity;
  readonly refs: Readonly<Record<string, string>>;
  readonly readOnly: true;
  readonly backupDigest: string;
}
/**
 * What a completed management action actually established.
 *
 * Most owner actions commit a new archive revision, and that is the `committed`
 * variant. Two maintenance actions do **not** commit — `backup` publishes an export
 * outside the archive, and `restore` produces a quarantined read-only candidate — so
 * they carry their own payload instead of a fabricated revision. Keeping the three
 * as one discriminated union is what lets the panel say "the backup was generated"
 * without inventing a commit, while "unknown outcome" stays unrepresentable as
 * success: it is `outcome === undefined` plus a held operation key.
 */
/** What `export` published: a verified directory of original and view bytes. */
export interface ExportSummary {
  readonly revision: string;
  readonly files: number;
  readonly digest: string;
  readonly completeness: "complete";
}
/**
 * The staged inventory `inventory_import` returns.
 *
 * It is a *preview*: nothing is committed until `commit_import` presents an approval for
 * this exact `digest`. `completeness: "partial"` is a real, legal answer — the import is
 * still stageable, and `exceptions` says what could not be read.
 */
export interface ImportInventory {
  readonly id: string;
  readonly digest: string;
  readonly entries: readonly { readonly path: string; readonly exportPath: string }[];
  readonly completeness: "complete" | "partial";
  readonly exceptions: readonly string[];
  readonly totalBytes: number;
  readonly mappingProposals: readonly string[];
}
/**
 * The owner-visible answer to `diagnose`.
 *
 * `diagnose` is a **read**: it fsck's the repository and reports what is there. It commits
 * nothing, so `revision` below is the head it observed, not a commit this action made.
 */
export interface Diagnosis {
  readonly archiveId: string;
  readonly revision: string;
  readonly format: string;
  readonly renderer: string;
  readonly paused: boolean;
  readonly authorizationEpoch: number;
  readonly bindings: number;
  readonly grants: number;
  readonly objects: number;
  readonly grantIds: readonly {
    readonly grantId: string;
    readonly rights: readonly string[];
    readonly scope: string;
    readonly revoked: boolean;
    /**
     * Who this grant was issued to, when the Host states it.
     *
     * Without it a revoke picker sees only ids, and `revoke` matches a grant purely by
     * `grant_id` — so the owner's own grant and a session's grant are indistinguishable, and
     * picking the wrong row silently revokes the wrong authorization. Optional because an
     * older Host omits it; a row without it is shown as unknown rather than guessed.
     */
    readonly subject?: ActorIdentity;
  }[];
}
/**
 * A previewed maintenance plan, to be executed by `maintain` with an owner approval.
 *
 * Previewing changes nothing; `digest` is what an approval must name for the execution to be
 * accepted, and `candidateId` names the backup candidate the plan was computed against.
 */
export interface MaintenancePlan {
  readonly id: string;
  readonly kind: "gc" | "purge";
  readonly archiveId: string;
  readonly revision: string;
  readonly backupDigest: string;
  readonly candidateId: string;
  readonly contentDigests: readonly string[];
  readonly reason: string;
  readonly affectedArtifacts: readonly string[];
  readonly retainedArtifacts: readonly string[];
  readonly knownReplicas: readonly string[];
  readonly unconfirmedExternalCopies: true;
  readonly digest: string;
}
/**
 * The replica configuration `configure_replica` persisted.
 *
 * No path and no credential *value*: the record names the approved identity, which is what
 * the owner needs in order to push.
 */
export interface ReplicaRecord {
  readonly id: string;
  readonly archiveId: string;
  readonly expectedIdentity: string;
  readonly expectedRevision: string | null;
  readonly state: "configured" | "pushed" | "unknown";
}
/**
 * What a completed management action actually established, discriminated by action.
 *
 * The rule this replaces: every action was required to answer with a `Receipt`
 * (`status: "committed"`, `committed_revision`). Only some actions do — the rest answer with
 * the payload that *is* their result, so requiring a receipt turned a successful operation
 * into "outcome unknown" and stranded the panel behind a recovery banner. Each variant below
 * is decoded strictly from the payload the Host really returns for that action, and no
 * variant invents a revision for an action that commits none.
 */
export type OperationOutcome =
  /**
   * A committing action: the receipt's immutable revision.
   *
   * `action` is present on the submit path (it is what the caller submitted) and absent on
   * the receipt-recovery path, because a stored receipt records the operation and its
   * revision but not the action's name — and inventing one there would be a claim the Host
   * never made.
   */
  | { readonly kind: "committed"; readonly action?: string; readonly revision: string }
  | { readonly kind: "backup"; readonly action: "backup"; readonly manifest: BackupManifest }
  | { readonly kind: "restore"; readonly action: "restore"; readonly candidate: QuarantineCandidate }
  | { readonly kind: "export"; readonly action: "export"; readonly summary: ExportSummary }
  | { readonly kind: "inventory"; readonly action: "inventory_import"; readonly inventory: ImportInventory }
  | { readonly kind: "diagnosis"; readonly action: "diagnose"; readonly diagnosis: Diagnosis }
  | { readonly kind: "plan"; readonly action: "plan_maintenance"; readonly plan: MaintenancePlan }
  | { readonly kind: "replica"; readonly action: "configure_replica"; readonly replica: ReplicaRecord }
  | { readonly kind: "push"; readonly action: "push_replica"; readonly pushedRevision: string }
  | { readonly kind: "fetch"; readonly action: "fetch_replica"; readonly candidateId: string; readonly head: string };
export interface Snapshot {
  readonly connected: boolean;
  readonly watching: boolean;
  readonly status: "disconnected" | "loading" | "ready" | "denied" | "error";
  readonly projects: readonly ProjectCard[];
  readonly owner?: OwnerContext;
  readonly location?: Fields;
  readonly approval?: Fields;
  readonly environment?: Fields;
  readonly environmentPreview?: Fields;
  readonly environmentPending?: Fields;
  readonly environmentResult?: Fields;
  readonly environmentBusy?: boolean;
  readonly environmentUncertain?: string;
  readonly selected?: ProjectCard;
  readonly view: View;
  readonly query?: Query;
  readonly page?: Page;
  readonly loading: boolean;
  readonly error?: Failure;
  readonly preview?: Preview;
  readonly submitting: boolean;
  readonly result?: Fields;
  /**
   * What the last completed management action actually established.
   *
   * `result` stays the Host's raw payload (so an "advanced" disclosure and existing
   * consumers keep working). This field is the *interpreted* fact, decoded strictly per
   * action: a committing action reports its revision, while `backup`/`restore` report
   * their own payloads rather than a revision they never had. Absent means no settled
   * success — either nothing ran yet, or the outcome is unconfirmed and the operation
   * key is held for receipt recovery.
   */
  readonly outcome?: OperationOutcome;
  readonly newer_revision?: string;
  readonly uncertain_operation?: string;
  readonly uncertain_project?: string;
  /**
   * Where the operation-recovery state machine is, when a write's outcome is unconfirmed.
   *
   * Kept separate from `uncertain_operation` on purpose: the operation key is the
   * non-sensitive handle that survives a revocation, while `recovery` describes what the
   * Client is currently able to say about it. A denied status must not strand the key.
   */
  readonly recovery?: RecoveryPhase;
  readonly recoveryError?: Failure;
  /** Owner-visible grant identities from a real `diagnose`, so `revoke` can name one. */
  readonly grants?: readonly Fields[];
  /** Restore candidates the Host actually quarantined, so activation can name one. */
  readonly candidates?: readonly Fields[];
  /**
   * Declared network replica destinations, or `undefined` before the read.
   *
   * `destinationsState` distinguishes three things a plain array cannot: the read
   * has not happened, the Host declares none (`unconfigured` — network replication
   * is not set up), or the list is usable. An empty array alone would be
   * indistinguishable from an unwired read, which is how a picker ends up silently
   * offering nothing and a user starts guessing keys.
   */
  readonly destinations?: readonly { readonly key: string; readonly identity: string }[];
  readonly destinationsState?: "available" | "unconfigured";
  /**
   * Native Workspace choices for the source picker.
   *
   * This lives in the controller rather than being computed inside the slot's `inject()`
   * thunk because that thunk is evaluated **once** per registration: a registry that
   * arrives later would update the underlying value but never re-render the panel, so a
   * user would see "no native Workspace" on a Host that has one. Publishing it as state
   * puts it on the same observable path the rest of the panel already uses.
   */
  readonly workspaces?: { readonly available: boolean; readonly choices: readonly { readonly workspace_id: string; readonly title: string; readonly path: string }[] };
}
const initial = (): Snapshot => ({ connected: false, watching: false, status: "disconnected", projects: [], view: "work", loading: false, submitting: false });
const unauthorized = (code: string): boolean => ["not_authorized", "owner_required", "authorization_changed", "permission_denied"].includes(code);

/** 40- or 64-hex commit identity, exactly as the archive writes it. */
const COMMIT_HEX = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
/** A SHA-256 digest, as `digestBytes` produces. */
const DIGEST_HEX = /^[a-f0-9]{64}$/;
/** The only candidate id shape `history.candidate()` mints. */
const CANDIDATE_ID = /^candidate_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The ref grammar the kernel itself enforces (`#refName`). */
const HISTORY_REF = /^refs\/[A-Za-z0-9_./-]+$/;

/**
 * Whether a ref name is one the archive kernel would have written.
 *
 * Mirrors `ArchiveKernel#refName` exactly, including the two rules a permissive character
 * class misses: no `..` anywhere in the name, and no segment that starts with `.` or ends
 * with `.lock`. A ref such as `refs/../escape` is a path traversal dressed as a ref, so a
 * payload carrying one is refused rather than compared against the archive's own refs.
 * @param name - the ref name to check.
 * @returns true only for a name the kernel accepts.
 */
function isKernelRef(name: string): boolean {
  if (!HISTORY_REF.test(name)) return false;
  if (name.includes("..")) return false;
  return name.split("/").every(segment => !segment.startsWith(".") && !segment.endsWith(".lock"));
}

/**
 * Read a closed record: every required key present and nothing else.
 *
 * Closed on purpose. These two payloads are the whole evidence that a backup exists or
 * that a restore candidate was unpacked; accepting an unknown key would mean accepting a
 * shape this Client cannot reason about, and ignoring it would hide the disagreement. A
 * malformed payload is therefore not "committed with extras" — it is undecodable, which
 * leaves the operation unconfirmed and the recovery path intact.
 * @param value - the decoded wire value.
 * @param required - keys that must be present.
 * @param optional - keys that may be present.
 * @returns the record, or undefined when the shape is wrong.
 */
function closedRecord(value: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> | undefined {
  if (!record(value)) return undefined;
  for (const key of required) if (!(key in value)) return undefined;
  for (const key of Object.keys(value)) if (!required.includes(key) && !optional.includes(key)) return undefined;
  return value;
}

/**
 * The archive identity both history payloads carry.
 * @param value - the `identity` field.
 * @returns the identity, or undefined when any part is missing or malformed.
 */
function decodeHistoryIdentity(value: unknown): HistoryIdentity | undefined {
  const identity = closedRecord(value, ["archiveId", "head", "format", "renderer"]);
  if (identity === undefined) return undefined;
  const { archiveId, head, format, renderer } = identity;
  if (typeof archiveId !== "string" || archiveId === "") return undefined;
  if (typeof head !== "string" || !COMMIT_HEX.test(head)) return undefined;
  if (typeof format !== "string" || format === "") return undefined;
  if (typeof renderer !== "string" || renderer === "") return undefined;
  return { archiveId, head, format, renderer };
}

/**
 * Decode the refs a backup bundle carries.
 *
 * A complete backup of a real archive always names at least one ref (the business ref the
 * kernel publishes), so an empty map is refused rather than read as "no history".
 * @param value - the `refs` field.
 * @returns the refs, or undefined when malformed or empty.
 */
function decodeHistoryRefs(value: unknown): Readonly<Record<string, string>> | undefined {
  if (!record(value) || Array.isArray(value)) return undefined;
  const entries = Object.entries(value);
  if (entries.length === 0) return undefined;
  const refs: Record<string, string> = {};
  for (const [name, oid] of entries) {
    if (!isKernelRef(name) || typeof oid !== "string" || !COMMIT_HEX.test(oid)) return undefined;
    refs[name] = oid;
  }
  return refs;
}

/**
 * Strictly decode a `history.backup` success payload (`ensemble-backup/v1`).
 *
 * This is deliberately not "any object with an identity": the bundle digest and byte count
 * are what a reviewer verifies the published directory against, and `completeness` is what
 * claims the export is the whole history. A payload missing any of them is not a backup
 * this Client can report as generated.
 * @param value - the Host's `manage` value for `action: "backup"`.
 * @returns the manifest, or undefined when it is not a complete v1 manifest.
 */
export function decodeBackupManifest(value: unknown): BackupManifest | undefined {
  const manifest = closedRecord(value, ["format", "identity", "bundle", "refs", "externalDependencies", "completeness"]);
  if (manifest === undefined) return undefined;
  if (manifest.format !== "ensemble-backup/v1") return undefined;
  if (manifest.completeness !== "complete") return undefined;
  const identity = decodeHistoryIdentity(manifest.identity);
  if (identity === undefined) return undefined;
  const bundle = closedRecord(manifest.bundle, ["digest", "bytes"]);
  if (bundle === undefined) return undefined;
  if (typeof bundle.digest !== "string" || !DIGEST_HEX.test(bundle.digest)) return undefined;
  if (typeof bundle.bytes !== "number" || !Number.isSafeInteger(bundle.bytes) || bundle.bytes < 0) return undefined;
  const refs = decodeHistoryRefs(manifest.refs);
  if (refs === undefined) return undefined;
  const dependencies = manifest.externalDependencies;
  if (!Array.isArray(dependencies) || !dependencies.every(entry => typeof entry === "string")) return undefined;
  return { format: "ensemble-backup/v1", identity, bundle: { digest: bundle.digest, bytes: bundle.bytes }, refs, externalDependencies: [...dependencies] as string[], completeness: "complete" };
}

/**
 * Strictly decode a `history.restore` success payload (a quarantine candidate).
 *
 * `readOnly` must be the literal `true`: `restore` never yields a writable archive, and
 * activation is a separate action that carries owner approval. A payload claiming
 * otherwise is a contract disagreement, not a success this Client may show.
 * @param value - the Host's `manage` value for `action: "restore"`.
 * @returns the candidate, or undefined when it is not a read-only verified candidate.
 */
export function decodeQuarantineCandidate(value: unknown): QuarantineCandidate | undefined {
  const candidate = closedRecord(value, ["id", "identity", "refs", "readOnly", "backupDigest"]);
  if (candidate === undefined) return undefined;
  if (typeof candidate.id !== "string" || !CANDIDATE_ID.test(candidate.id)) return undefined;
  if (candidate.readOnly !== true) return undefined;
  if (typeof candidate.backupDigest !== "string" || !DIGEST_HEX.test(candidate.backupDigest)) return undefined;
  const identity = decodeHistoryIdentity(candidate.identity);
  if (identity === undefined) return undefined;
  const refs = decodeHistoryRefs(candidate.refs);
  if (refs === undefined) return undefined;
  return { id: candidate.id, identity, refs, readOnly: true, backupDigest: candidate.backupDigest };
}

/** A non-negative safe integer, as every byte counter and count in these payloads is. */
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
/** A non-empty string. */
function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}
/** An array whose every element is a non-empty string. */
function isTextList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(isText);
}
/** The id shapes the maintenance engine mints for its short-lived staged objects. */
const INVENTORY_ID = /^inventory_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PLAN_ID = /^maintenance_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REPLICA_ID = /^replica_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Decode the `export` result: a published directory summary.
 * @param value - the Host's `manage` value for `action: "export"`.
 * @returns the summary, or undefined when it is not a complete export.
 */
export function decodeExportSummary(value: unknown): ExportSummary | undefined {
  const summary = closedRecord(value, ["revision", "files", "digest", "completeness"]);
  if (summary === undefined) return undefined;
  if (typeof summary.revision !== "string" || !COMMIT_HEX.test(summary.revision)) return undefined;
  if (!isCount(summary.files) || summary.files === 0) return undefined;
  if (typeof summary.digest !== "string" || !DIGEST_HEX.test(summary.digest)) return undefined;
  if (summary.completeness !== "complete") return undefined;
  return { revision: summary.revision, files: summary.files, digest: summary.digest, completeness: "complete" };
}

/**
 * Decode the `inventory_import` result: the staged inventory.
 *
 * Every entry is a `{path, export_path}` pair, and `mapping_proposals`/`exceptions` are what
 * the owner reviews before `commit_import`. A missing digest is refused because the commit
 * approval is bound to it.
 * @param value - the Host's `manage` value for `action: "inventory_import"`.
 * @returns the inventory, or undefined when it is not a stageable inventory.
 */
export function decodeImportInventory(value: unknown): ImportInventory | undefined {
  const inventory = closedRecord(
    value,
    ["id", "digest", "entries", "completeness", "exceptions", "total_bytes", "mapping_proposals"],
    ["original_links"],
  );
  if (inventory === undefined) return undefined;
  if (typeof inventory.id !== "string" || !INVENTORY_ID.test(inventory.id)) return undefined;
  if (typeof inventory.digest !== "string" || !DIGEST_HEX.test(inventory.digest)) return undefined;
  if (inventory.completeness !== "complete" && inventory.completeness !== "partial") return undefined;
  if (!isTextList(inventory.exceptions) || !isTextList(inventory.mapping_proposals)) return undefined;
  if (!isCount(inventory.total_bytes)) return undefined;
  if (!Array.isArray(inventory.entries)) return undefined;
  const entries: { path: string; exportPath: string }[] = [];
  for (const entry of inventory.entries) {
    const row = closedRecord(entry, ["path", "export_path"], ["kind", "bytes", "digest", "link", "error"]);
    if (row === undefined || typeof row.path !== "string" || typeof row.export_path !== "string") return undefined;
    if (!isText(row.path) || !isText(row.export_path)) return undefined;
    entries.push({ path: row.path, exportPath: row.export_path });
  }
  if (inventory.original_links !== undefined && !Array.isArray(inventory.original_links)) return undefined;
  return {
    id: inventory.id, digest: inventory.digest, entries,
    completeness: inventory.completeness, exceptions: [...inventory.exceptions],
    totalBytes: inventory.total_bytes, mappingProposals: [...inventory.mapping_proposals],
  };
}

/**
 * Decode the `diagnose` result.
 *
 * Deliberately tolerant about extra keys — `capacity` and `refs` are projections that may
 * grow — and strict about the identifying facts, because a diagnosis that does not name the
 * archive and revision it examined is not a diagnosis of the archive the owner asked about.
 * @param value - the Host's `manage` value for `action: "diagnose"`.
 * @returns the diagnosis, or undefined when it does not identify an archive.
 */
/**
 * Decode one grant subject, closed.
 *
 * The shape is exactly `ActorIdentity`: an owner's three fields or a session's two ids. No
 * name is accepted even if a Host offered one — a revoke picker must act on what `revoke`
 * matches, and a display name would invite the same "looks right, revokes the wrong grant"
 * mistake this projection exists to prevent.
 * @param value - the `subject` of one `grant_ids` row.
 * @returns the identity; throws nothing, returns `undefined` for a malformed row.
 */
function decodeGrantSubject(value: unknown): ActorIdentity | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return invalidSubject();
  const subject = value as Record<string, unknown>;
  if (subject.kind === "owner") {
    if (!onlyKeys(subject, ["kind", "ownerId", "hostAuthorityId"])) return invalidSubject();
    if (!isText(subject.ownerId) || !isText(subject.hostAuthorityId)) return invalidSubject();
    return { kind: "owner", ownerId: subject.ownerId, hostAuthorityId: subject.hostAuthorityId };
  }
  if (subject.kind === "session") {
    if (!onlyKeys(subject, ["kind", "sessionId", "rootSessionId"])) return invalidSubject();
    if (!isText(subject.sessionId) || !isText(subject.rootSessionId)) return invalidSubject();
    return { kind: "session", sessionId: subject.sessionId, rootSessionId: subject.rootSessionId };
  }
  return invalidSubject();
}
/** A subject that is present but malformed must fail the read, not degrade to "unknown". */
function invalidSubject(): never {
  throw new ClientFailure({ code: "invalid_response", message: "The archive returned an invalid grant subject." });
}
/** Whether `value` has no keys beyond `allowed`. */
function onlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}

export function decodeDiagnosis(value: unknown): Diagnosis | undefined {
  const diagnosis = closedRecord(
    value,
    ["archive_id", "revision", "format", "renderer", "paused", "authorization_epoch", "bindings", "grants", "grant_ids", "objects"],
    ["capacity", "refs"],
  );
  if (diagnosis === undefined) return undefined;
  if (!isText(diagnosis.archive_id) || typeof diagnosis.revision !== "string" || !COMMIT_HEX.test(diagnosis.revision)) return undefined;
  if (typeof diagnosis.format !== "string" && typeof diagnosis.format !== "number") return undefined;
  if (typeof diagnosis.renderer !== "string" || typeof diagnosis.paused !== "boolean") return undefined;
  if (!isCount(diagnosis.authorization_epoch) || !isCount(diagnosis.bindings) || !isCount(diagnosis.grants) || !isCount(diagnosis.objects)) return undefined;
  if (!Array.isArray(diagnosis.grant_ids)) return undefined;
  const grantIds: Diagnosis["grantIds"][number][] = [];
  for (const entry of diagnosis.grant_ids) {
    const row = closedRecord(entry, ["grant_id", "rights", "scope", "revoked"], ["expires_at", "subject"]);
    if (row === undefined || !isText(row.grant_id) || !isTextList(row.rights) || !isText(row.scope) || typeof row.revoked !== "boolean") return undefined;
    grantIds.push({
      grantId: row.grant_id, rights: [...row.rights], scope: row.scope, revoked: row.revoked,
      ...(row.subject === undefined ? {} : { subject: decodeGrantSubject(row.subject) }),
    });
  }
  return {
    archiveId: diagnosis.archive_id, revision: diagnosis.revision,
    format: String(diagnosis.format), renderer: diagnosis.renderer, paused: diagnosis.paused,
    authorizationEpoch: diagnosis.authorization_epoch, bindings: diagnosis.bindings,
    grants: diagnosis.grants, objects: diagnosis.objects, grantIds,
  };
}

/**
 * Decode the `plan_maintenance` result.
 *
 * A plan is not an execution: `digest` is the exact approval target and `candidateId` the
 * backup the plan was computed against, so both are required. `unconfirmedExternalCopies`
 * must be the literal `true` — a plan that claimed certainty about copies outside this Host
 * would be lying.
 * @param value - the Host's `manage` value for `action: "plan_maintenance"`.
 * @returns the plan, or undefined when it is not a usable plan.
 */
export function decodeMaintenancePlan(value: unknown): MaintenancePlan | undefined {
  const plan = closedRecord(
    value,
    ["id", "kind", "archiveId", "revision", "backupDigest", "candidateId", "contentDigests", "reason",
      "affectedCommits", "affectedArtifacts", "retainedArtifacts", "rebuildPolicy", "knownReplicas",
      "knownLocalCopies", "unconfirmedExternalCopies", "digest", "plan_ref"],
  );
  if (plan === undefined) return undefined;
  if (typeof plan.id !== "string" || !PLAN_ID.test(plan.id)) return undefined;
  if (plan.kind !== "gc" && plan.kind !== "purge") return undefined;
  if (!isText(plan.archiveId) || typeof plan.revision !== "string" || !COMMIT_HEX.test(plan.revision)) return undefined;
  if (typeof plan.backupDigest !== "string" || !DIGEST_HEX.test(plan.backupDigest)) return undefined;
  if (typeof plan.digest !== "string" || !DIGEST_HEX.test(plan.digest)) return undefined;
  if (!isText(plan.candidateId)) return undefined;
  if (!isTextList(plan.contentDigests) || !isTextList(plan.affectedArtifacts) || !isTextList(plan.retainedArtifacts) || !isTextList(plan.knownReplicas)) return undefined;
  if (!Array.isArray(plan.affectedCommits) || !plan.affectedCommits.every(entry => typeof entry === "string" && COMMIT_HEX.test(entry))) return undefined;
  if (typeof plan.reason !== "string" || typeof plan.rebuildPolicy !== "string") return undefined;
  if (plan.unconfirmedExternalCopies !== true) return undefined;
  if (!Array.isArray(plan.knownLocalCopies)) return undefined;
  if (!record(plan.plan_ref) || plan.plan_ref.kind !== "reported") return undefined;
  return {
    id: plan.id, kind: plan.kind, archiveId: plan.archiveId, revision: plan.revision,
    backupDigest: plan.backupDigest, candidateId: plan.candidateId, contentDigests: [...plan.contentDigests],
    reason: plan.reason, affectedArtifacts: [...plan.affectedArtifacts], retainedArtifacts: [...plan.retainedArtifacts],
    knownReplicas: [...plan.knownReplicas], unconfirmedExternalCopies: true, digest: plan.digest,
  };
}

/**
 * Decode the `configure_replica` result: the persisted replica record.
 * @param value - the Host's `manage` value for `action: "configure_replica"`.
 * @returns the record, or undefined when it is not a configured replica.
 */
export function decodeReplicaRecord(value: unknown): ReplicaRecord | undefined {
  const replica = closedRecord(
    value,
    ["id", "archiveId", "destinationHandle", "expectedIdentity", "credentialHandle", "expectedRevision", "state"],
    ["lastLocalRevision"],
  );
  if (replica === undefined) return undefined;
  if (typeof replica.id !== "string" || !REPLICA_ID.test(replica.id)) return undefined;
  if (!isText(replica.archiveId) || !isText(replica.expectedIdentity)) return undefined;
  if (replica.expectedRevision !== null && (typeof replica.expectedRevision !== "string" || !COMMIT_HEX.test(replica.expectedRevision))) return undefined;
  if (replica.state !== "configured" && replica.state !== "pushed" && replica.state !== "unknown") return undefined;
  return {
    id: replica.id, archiveId: replica.archiveId, expectedIdentity: replica.expectedIdentity,
    expectedRevision: replica.expectedRevision, state: replica.state,
  };
}

/**
 * Decode the `push_replica` result.
 *
 * `state: "pushed"` is the success marker, and the revision is the one the *remote* was
 * observed at after the push — not a local commit.
 * @param value - the Host's `manage` value for `action: "push_replica"`.
 * @returns the observed revision, or undefined when the push did not land.
 */
export function decodePushResult(value: unknown): { revision: string } | undefined {
  const pushed = closedRecord(value, ["state", "revision"]);
  if (pushed === undefined || pushed.state !== "pushed") return undefined;
  if (typeof pushed.revision !== "string" || !COMMIT_HEX.test(pushed.revision)) return undefined;
  return { revision: pushed.revision };
}

/**
 * Decode the `fetch_replica` result: a verified read-only quarantine candidate.
 *
 * Deliberately a different shape from `restore`'s candidate: a fetch is identified by
 * `candidateId` + `head` (there is no manifest-verified `id`/`backupDigest` pair), and
 * activation of it is a separate approved action.
 * @param value - the Host's `manage` value for `action: "fetch_replica"`.
 * @returns the candidate references, or undefined when the fetch did not produce one.
 */
export function decodeFetchResult(value: unknown): { candidateId: string; head: string } | undefined {
  const fetched = closedRecord(value, ["candidateId", "head", "readOnly"]);
  if (fetched === undefined || fetched.readOnly !== true) return undefined;
  if (!isText(fetched.candidateId) || typeof fetched.head !== "string" || !COMMIT_HEX.test(fetched.head)) return undefined;
  return { candidateId: fetched.candidateId, head: fetched.head };
}

/**
 * Read a committing action's receipt: `status: "committed"` plus an immutable revision.
 *
 * Deliberately tolerant about *extra* keys and strict about the one fact that matters. A
 * receipt carries a growing set of projections (`operation_id`, `head_revision`, `sequence`,
 * `changed`, `documents`, `result`, …); a closed shape here would turn every future addition
 * into a false "outcome unknown" for `pause`, `grant`, `initialize` and the rest — the exact
 * opposite of this fix. What it does require is a real revision: `committed` without one is
 * not a commit a caller can revalidate or read against, so it is not reported as settled.
 * @param value - the Host's decoded `manage` value.
 * @returns the committed revision, or undefined when this is not a committed receipt.
 */
function decodeCommittedRevision(value: unknown): string | undefined {
  if (!record(value) || value.status !== "committed") return undefined;
  const revision = value.committed_revision;
  return typeof revision === "string" && COMMIT_HEX.test(revision) ? revision : undefined;
}

/**
 * Interpret one completed management action **by its own action name**.
 *
 * The design rule this replaces: every action was required to answer with a `Receipt`
 * (`status: "committed"`), so a successful `backup` — which answers with a manifest — and a
 * successful `restore` — which answers with a quarantine candidate — were both reported as
 * `outcome_unknown`, stranding a real write behind a recovery banner. The fix is not to
 * relax the check; it is to require the right evidence for the right action:
 *
 * - `backup` → a complete `ensemble-backup/v1` manifest;
 * - `restore` → a verified read-only quarantine candidate;
 * - `export` / `inventory_import` / `diagnose` / `plan_maintenance` / `configure_replica` /
 *   `push_replica` / `fetch_replica` → the staging, diagnosis, plan, replica or candidate
 *   payload each of those really returns;
 * - every other action → a committed receipt naming an immutable revision.
 *
 * Each action accepts **only** its own success shape, decoded closed. A payload for a
 * different action is refused: a manifest is not a receipt, a candidate is not a backup, and
 * a previewed plan is not an execution. That matters because the alternative — accepting
 * "whatever looks successful" — is how a Client reports a write it cannot prove. Every
 * refusal here leaves the operation unconfirmed, so the receipt/idempotence path still
 * applies.
 * @param action - the action the caller submitted.
 * @param value - the Host's decoded `manage` value.
 * @returns the interpreted outcome, or undefined when the answer is not valid success.
 */
export function decodeActionResult(action: string, value: unknown): OperationOutcome | undefined {
  // Strictly by action: an answer is only accepted as the shape that action really returns.
  // There is no fallback from one action's payload to another's, and no "any object with an
  // identity" escape hatch — a Host that answered with the wrong shape has not confirmed
  // anything, so the caller reports the outcome as unknown and keeps its operation key.
  switch (action) {
    case "backup": {
      const manifest = decodeBackupManifest(value);
      return manifest === undefined ? undefined : { kind: "backup", action: "backup", manifest };
    }
    case "restore": {
      const candidate = decodeQuarantineCandidate(value);
      return candidate === undefined ? undefined : { kind: "restore", action: "restore", candidate };
    }
    case "export": {
      const summary = decodeExportSummary(value);
      return summary === undefined ? undefined : { kind: "export", action: "export", summary };
    }
    case "inventory_import": {
      const inventory = decodeImportInventory(value);
      return inventory === undefined ? undefined : { kind: "inventory", action: "inventory_import", inventory };
    }
    case "diagnose": {
      const diagnosis = decodeDiagnosis(value);
      return diagnosis === undefined ? undefined : { kind: "diagnosis", action: "diagnose", diagnosis };
    }
    case "plan_maintenance": {
      const plan = decodeMaintenancePlan(value);
      return plan === undefined ? undefined : { kind: "plan", action: "plan_maintenance", plan };
    }
    case "configure_replica": {
      const replica = decodeReplicaRecord(value);
      return replica === undefined ? undefined : { kind: "replica", action: "configure_replica", replica };
    }
    case "push_replica": {
      const pushed = decodePushResult(value);
      return pushed === undefined ? undefined : { kind: "push", action: "push_replica", pushedRevision: pushed.revision };
    }
    case "fetch_replica": {
      const fetched = decodeFetchResult(value);
      return fetched === undefined ? undefined : { kind: "fetch", action: "fetch_replica", candidateId: fetched.candidateId, head: fetched.head };
    }
    default: {
      // Every remaining owner action commits a revision and answers with a receipt.
      const revision = decodeCommittedRevision(value);
      return revision === undefined ? undefined : { kind: "committed", action, revision };
    }
  }
}

/** One lifetime owns snapshots, authorization, navigation, pagination and pending writes.
 * Transport cancellation is deliberately not called rollback: uncertain writes keep a receipt id.
 */
export class WorkspaceController {
  private state: Snapshot = initial();
  private listeners = new Set<() => void>();
  private lifetime = 0;
  private request = 0;
  private catalogRequest = 0;
  private disposed = false;
  private watchHandle?: WatchHandle;
  private watchGeneration = 0;
  private environmentGeneration = 0;
  /**
   * The write this controller has in flight, and — once the Host has answered — the
   * revision it committed.
   *
   * An owner write that changes the authorization epoch makes the archive's own watch
   * report a new epoch, and that must not erase the confirmation of the write that caused
   * it. Attribution is by *proven* causality, not by "a write was pending":
   *
   * - an epoch notification that arrives **before** the Host's answer cannot be our
   *   write's effect (we have no confirmation yet), so it is foreign and clears
   *   everything;
   * - one that arrives **after** the answer is ours only when its `read_revision` equals
   *   the revision the Host said it committed.
   *
   * That is why `committedRevision` is recorded here rather than a boolean flag: a flag
   * would excuse a real revocation that happened to land during a write.
   *
   * `authorityChanged` is deliberately **phase-independent**: it records that authority
   * moved on the other channel while this exact write was registered — the watch and the
   * management RPC are independent, so it may arrive before the answer, after it, or
   * during the refresh that follows it. It never means "our write was authorised": it
   * means current access has not been re-established yet, and protected content must not
   * be shown until the Host is asked again.
   */
  private pendingWrite?: { readonly operationId: string; readonly projectId: string; committedRevision?: string; readonly authorityChanged?: boolean };
  /**
   * The submit that currently owns the `submitting` flag.
   *
   * `submitting` is a single global boolean, but a submit belongs to one project. When the
   * operator switches projects mid-flight, the old answer is discarded as superseded (it must
   * not write the new project's result/outcome/epoch) — and the old request must then no
   * longer be able to *release* the flag either, because by then a new submit may own it.
   * Recording the owner makes the release conditional: only the operation that still holds
   * the flag may clear it. Without this, an old response completing after a project switch
   * left `submitting` true forever (`canManage` false for every action until a reload), and
   * an unconditional reset in `finally` would instead let a stale answer unlock a newer one.
   */
  private activeSubmit?: { readonly operationId: string; readonly projectId: string };
  constructor(private readonly remote: ArchiveRemote, private readonly operationId: () => string = () => crypto.randomUUID()) {}
  readonly getSnapshot = (): Snapshot => this.state;
  readonly subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(patch: Partial<Snapshot>): void { if (this.disposed) return; this.state = { ...this.state, ...patch }; for (const listener of this.listeners) listener(); }
  private clear(status: Snapshot["status"], error?: Failure): void {
    ++this.lifetime; ++this.request; ++this.environmentGeneration;
    // A catalogue read is authority state, so disconnect/denial/unload must supersede it:
    // a late answer may not republish an owner it is no longer allowed to speak for.
    ++this.catalogRequest;
    // Every caller of `clear` is a foreign supersession (disconnect, denial, another
    // project, unload), so an in-flight write can no longer be reported against it.
    this.pendingWrite = undefined;
    this.activeSubmit = undefined;
    this.stopWatch();
    this.publish({ status, projects: [], owner: undefined, location: undefined, approval: undefined, environment: undefined, environmentPreview: undefined, environmentPending: undefined, environmentResult: undefined, environmentBusy: false, selected: undefined, page: undefined, preview: undefined, result: undefined, outcome: undefined, query: undefined,
      loading: false, watching: false, submitting: false, newer_revision: undefined, grants: undefined, candidates: undefined, error });
  }
  async connection(connected: boolean): Promise<void> {
    if (this.disposed) return;
    this.clear(connected ? "loading" : "disconnected");
    this.publish({ connected });
    if (connected) await this.refreshProjects();
  }
  /**
   * Read the owner catalogue, which is *authority* state: who may read, and which projects
   * exist. It is deliberately fenced by `catalogRequest`, not by the selection lifetime.
   *
   * Selection and authority move for different reasons. A user picking a project from the
   * still-usable cached options bumps the selection lifetime (rightly — an in-flight page
   * read belongs to the old selection), but that must not cancel the archive's authority
   * read: doing so stranded `status` in "loading" with no owner, and silently dropped a
   * refusal that arrived afterwards. So only a newer catalogue request, or a genuine
   * authority boundary (`clear`, `invalidate`, `dispose`), supersedes this read.
   *
   * The selection is re-derived from `state.selected` *after* the await, so whatever the user
   * has chosen by then is what gets adopted.
   */
  async refreshProjects(options: { ownWrite?: boolean } = {}): Promise<void> {
    if (!this.state.connected || this.disposed) return;
    const request = ++this.catalogRequest;
    this.publish({ status: "loading", error: undefined });
    try {
      const owner = decodeOwner(await this.remote.projects({}));
      const projects = owner.projects;
      if (request !== this.catalogRequest || this.disposed) return;
      const prior = this.state.selected;
      const selected = projects.find(item => item.project_id === prior?.project_id);
      if (prior && (!selected || selected.authorization_epoch !== prior.authorization_epoch)) {
        ++this.lifetime; ++this.request;
        this.stopWatch();
        // An epoch change caused by this controller's own committed write is not a
        // revocation: the confirmation of that write is still true, so it survives the
        // revalidation. A foreign epoch change still clears it.
        this.publish({ page: undefined, query: undefined, preview: undefined, ...(options.ownWrite === true ? {} : { result: undefined, outcome: undefined }), loading: false, newer_revision: undefined });
      }
      this.publish({ owner, projects, selected, status: "ready",
        ...(selected && prior && selected.read_revision !== prior.read_revision ? { newer_revision: selected.read_revision } : {}) });
      if (selected && !this.watchHandle) this.startWatch(selected);
    } catch (error) {
      if (request !== this.catalogRequest || this.disposed) return;
      const failure = failureOf(error);
      this.clear(unauthorized(failure.code) ? "denied" : "error", failure);
    }
  }
  /**
   * Select a project. Re-selecting the project already selected is a no-op.
   *
   * Idempotence is judged on the *whole* selection, not the id: when the catalogue now reports
   * a different `authorization_epoch` or `read_revision` for the same id, that is a new
   * authority context and must be adopted exactly as before. Only a candidate identical to the
   * current selection takes the early return — reopening the same project must not churn the
   * lifetime or tear down a live watch.
   */
  select(projectId: string): void {
    const selected = this.state.projects.find(item => item.project_id === projectId);
    if (!selected || !this.state.connected) return;
    const prior = this.state.selected;
    if (prior !== undefined && prior.project_id === selected.project_id
      && prior.authorization_epoch === selected.authorization_epoch && prior.read_revision === selected.read_revision) return;
    ++this.lifetime; ++this.request;
    // Selecting another project is a foreign supersession: an in-flight write's answer
    // must not be reported against a different project.
    if (this.pendingWrite !== undefined && this.pendingWrite.projectId !== selected.project_id) this.pendingWrite = undefined;
    this.stopWatch();
    // A submit that belonged to the project we are leaving no longer owns the busy flag.
    // Releasing it here is a *local* UI decision, not a claim about the server: the write may
    // well have landed, so `uncertain_operation` (and its project) is deliberately left in
    // place and `receipt()` can still settle it. What we must not do is wait for that old
    // answer to come back, because it is already superseded and would never release anything.
    const abandonedSubmit = this.activeSubmit !== undefined && this.activeSubmit.projectId !== selected.project_id;
    if (abandonedSubmit) this.activeSubmit = undefined;
    this.publish({ selected, approval: undefined, page: undefined, query: undefined, preview: undefined, result: undefined, outcome: undefined, error: undefined, loading: false, newer_revision: undefined,
      ...(abandonedSubmit ? { submitting: false } : {}) });
    this.startWatch(selected);
  }
  private stopWatch(): void { ++this.watchGeneration; this.watchHandle?.dispose(); this.watchHandle = undefined; this.publish({ watching: false }); }
  private startWatch(project: ProjectCard): void {
    const token = ++this.watchGeneration;
    void (async () => {
      try {
        const handle = this.remote.watch({ project_id: project.project_id });
        this.watchHandle = handle;
        for await (const frame of handle) {
          if (token !== this.watchGeneration || this.disposed) return;
          const event = unwrap(frame);
          if (event.project_id !== project.project_id || event.authorization_epoch !== project.authorization_epoch) { this.invalidate(typeof event.read_revision === "string" ? event.read_revision : undefined); return; }
          if (typeof event.read_revision !== "string") throw new ClientFailure({ code: "invalid_response", message: "Invalid archive notification." });
          this.publish({ watching: true, ...(event.read_revision !== project.read_revision ? { newer_revision: event.read_revision } : {}) });
        }
        if (token === this.watchGeneration && !this.disposed) this.clear("error", { code: "watch_ended", message: "Archive access monitoring stopped. Refresh access before continuing." });
      } catch (error) { if (token === this.watchGeneration && !this.disposed) this.clear("error", failureOf(error)); }
    })();
  }
  /**
   * Change the visible view. Repeating the view that is already shown is a no-op.
   *
   * The tab bar calls this for every click, including the current tab. The read that fills a
   * view is triggered by a change of `view`/`project_id`, so bumping the request token and
   * clearing `page`/`query` here would blank an already-rendered view with nothing scheduled
   * to re-fill it — and would discard an answer still in flight. Navigating to a *different*
   * view keeps its existing meaning: cached content is cleared and in-flight reads are
   * cancelled. An explicit refresh is `refreshView()`, a deliberately separate intent.
   */
  navigate(view: View): void {
    if (view === this.state.view) return;
    ++this.request;
    this.publish({ view, query: undefined, page: undefined, preview: undefined, result: undefined, outcome: undefined, loading: false, error: undefined });
  }
  async read(query: Query, next = false): Promise<void> {
    const project = this.state.selected;
    if (!project || !this.state.connected || this.disposed || (next && (this.state.loading || !this.state.page?.next_cursor))) return;
    const generation = this.lifetime, request = ++this.request;
    const previous = this.state.page;
    // Only a caller's explicit refresh can advance a snapshot. Continuations reuse its exact query.
    const base = next ? this.state.query! : query;
    const revision = next ? previous!.read_revision : "revision" in query && typeof query.revision === "string" ? query.revision : project.read_revision;
    const pinned = !["receipt", "context", "projects", "environment_preferences"].includes(String(base.kind));
    const input = { ...base, project_id: project.project_id, ...(pinned ? { revision } : {}), ...(next ? { cursor: previous!.next_cursor! } : {}) };
    this.publish({ loading: true, error: undefined, ...(!next ? { page: undefined, query: base } : {}) });
    try {
      const page = decodePage(await this.remote.query(json(input) as Fields));
      if (generation !== this.lifetime || request !== this.request || this.disposed) return;
      if (page.authorization_epoch !== project.authorization_epoch) {
        this.clear("denied", { code: "authorization_changed", message: "Permissions changed. Refresh projects before reading again." }); return;
      }
      if (pinned && page.read_revision !== revision) throw new ClientFailure({ code: "snapshot_mismatch", message: "The archive returned a different snapshot. Open the view again." });
      // Bound the rendered page collection; a continuation replaces a content byte page (never concatenates partial UTF-8).
      const bytePage = base.kind === "artifact" || base.kind === "object";
      const items = next && !bytePage ? [...previous!.items, ...page.items] : page.items;
      if (items.length > 1000) throw new ClientFailure({ code: "budget_exceeded", message: "Refine the query to show fewer than 1,000 records." });
      this.publish({ loading: false, page: { ...page, items } });
    } catch (error) {
      if (generation !== this.lifetime || request !== this.request || this.disposed) return;
      const failure = failureOf(error);
      if (unauthorized(failure.code)) this.clear("denied", failure);
      else this.publish({ loading: false, error: failure });
    }
  }
  async refreshView(): Promise<void> {
    const selected = this.state.selected, query = this.state.query;
    await this.refreshProjects();
    if (selected && query && this.state.selected?.project_id === selected.project_id) {
      const fresh = { ...query };
      if ("revision" in fresh) delete fresh.revision;
      if ("cursor" in fresh) delete fresh.cursor;
      this.publish({ newer_revision: undefined });
      await this.read(fresh);
    }
  }
  /**
   * Push notifications never grant permission; they only invalidate cached authority.
   *
   * The watch and the management RPC are **independent async channels**, so arrival order
   * proves nothing: the Host can commit, the watch can deliver the new epoch, and the RPC
   * answer can still arrive afterwards. Therefore a notification is never classified as
   * "foreign" by timing:
   *
   * - protected content is cleared in every case, because it was read under the previous
   *   authority and must not be shown after authority moved;
   * - the *pending write is kept*, because only the RPC answer can say whether our
   *   operation committed. Discarding it here is what would lose a legitimate write;
   * - the notification is attributed to our write only when the Host has already confirmed
   *   a commit and the notification names that exact immutable revision, and even then it
   *   proves the *commit fact* only — current access is re-established separately by
   *   revalidating the archive/project/subject with the Host.
   */
  invalidate(readRevision?: string): void {
    const own = this.pendingWrite;
    const attributed = own?.committedRevision !== undefined && readRevision === own.committedRevision;
    ++this.lifetime; ++this.request;
    // Authority moved: an in-flight catalogue read must not restore the catalogue afterwards.
    ++this.catalogRequest;
    this.stopWatch();
    this.publish({ status: "denied", projects: [], owner: undefined, selected: undefined, page: undefined, query: undefined, preview: undefined,
      loading: false, watching: false, newer_revision: undefined, grants: undefined, candidates: undefined,
      ...(attributed ? {} : { result: undefined, outcome: undefined }),
      error: { code: "authorization_changed", message: "Archive access changed. Refresh projects to revalidate access." } });
    // Keep the registration and record that current authority still has to be
    // re-established. This is not conditional on the notification arriving *before* the
    // RPC answer: either channel may win, and the answer itself may already be in hand when
    // the watch frame lands. Dropping this on the attributed path is what stranded a
    // genuinely committed write in `denied`.
    if (own !== undefined) this.pendingWrite = { ...own, authorityChanged: true };
  }
  canManage(action: string): boolean {
    const state = this.state;
    return state.connected && state.status === "ready" && !state.submitting && !this.blockedByUncertainty()
      && (action === "initialize" ? state.owner?.capabilities.includes(action) === true : state.watching && !!state.selected && state.selected.capabilities.includes(action));
  }
  /**
   * Whether an unresolved operation blocks writes for the **current selection**.
   *
   * The receipt key is global on purpose: an unconfirmed write must stay settleable after the
   * operator navigates away, which is why `uncertain_operation`/`uncertain_project` survive a
   * project switch. Its *blocking* effect, though, is per project. An unconfirmed write on
   * project A says nothing about project B, and treating it as global left the operator unable
   * to work on B at all — the second half of the stuck-UI bug. A key with no project scope
   * (such as `initialize`) still blocks everything, because it is not attributable to one
   * project and a second initialization must not be started on a guess.
   * @returns true when the current selection carries the unresolved operation.
   */
  private blockedByUncertainty(): boolean {
    const state = this.state;
    if (state.uncertain_operation === undefined) return false;
    const scope = state.uncertain_project;
    if (scope === undefined || scope === "") return true;
    return scope === state.selected?.project_id;
  }
  /**
   * Choose an owner location.
   *
   * Two shapes, and they are not interchangeable: a filesystem location names an
   * absolute `path`, while a network replica names a deployment-declared
   * `destinationKey` and **must not carry a path** (the Host refuses a replica
   * selection that has one, and refuses an undeclared key). Building the request
   * here — rather than letting a caller pass a loose object — is what keeps the UI
   * from sending a shape that can only be rejected.
   */
  async choose(kind: string, selection: { path?: string; world: string; destinationKey?: string }): Promise<void> {
    if (!this.state.connected || !this.state.owner || this.state.submitting) return;
    const generation = this.lifetime;
    const request: Record<string, string> = { kind, world: selection.world };
    if (kind === "replica") {
      if (typeof selection.destinationKey !== "string" || selection.destinationKey === "") {
        this.publish({ error: { code: "invalid_input", message: "A network replica needs a declared destination name; an absolute path cannot identify a remote archive." } });
        return;
      }
      request.destinationKey = selection.destinationKey;
    } else {
      if (typeof selection.path !== "string" || selection.path.trim() === "") {
        this.publish({ error: { code: "invalid_input", message: "This location kind needs an absolute path in the selected execution world." } });
        return;
      }
      request.path = selection.path;
    }
    try {
      const location = json(unwrap(await this.remote.choose(request))) as Fields;
      if (generation !== this.lifetime || this.disposed) return;
      this.publish({ location }); await this.refreshProjects();
    } catch (error) { if (generation === this.lifetime) this.publish({ error: failureOf(error) }); }
  }
  async readEnvironment(request: Fields = { action: "environment_read" }): Promise<void> {
    if (!this.state.owner || !this.state.connected || this.state.environmentBusy) return;
    const generation = this.environmentGeneration;
    this.publish({ environmentBusy: true, error: undefined });
    try {
      const value = json(unwrap(await this.remote.environment(request))) as Fields;
      if (generation !== this.environmentGeneration || this.disposed) return;
      this.publish({ environmentBusy: false, ...(request.action === "environment_read" ? { environment: value } : { environmentPreview: value }) });
    } catch (error) { if (generation === this.environmentGeneration) { const failure = failureOf(error); this.publish({ environmentBusy: false, error: failure, ...(!["outcome_unknown", "connection_lost"].includes(failure.code) ? { environmentUncertain: undefined } : {}) }); if (unauthorized(failure.code)) this.clear("denied", failure); } }
  }
  prepareEnvironment(input: Fields): void {
    if (!this.state.owner || !this.state.connected || this.state.environmentBusy) return;
    if (this.state.environmentUncertain && input.action !== "environment_reconcile") { this.publish({ error: { code: "outcome_unknown", message: "Reconcile the previous environment application before another write." } }); return; }
    const expected = this.state.environment?.read_revision;
    if (typeof expected !== "string" && input.action !== "environment_set") return;
    this.publish({ environmentPending: { ...json(input) as Fields, expected_revision: typeof expected === "string" ? expected : "absent", operation_id: this.operationId() }, error: undefined });
  }
  cancelEnvironment(): void { this.publish({ environmentPending: undefined }); }
  async submitEnvironment(): Promise<void> {
    const request = this.state.environmentPending;
    if (!request || !this.state.owner || !this.state.connected || this.state.environmentBusy || request.expected_revision !== (this.state.environment?.read_revision ?? "absent")) return;
    const generation = this.environmentGeneration;
    this.publish({ environmentBusy: true, environmentUncertain: String(request.operation_id), error: undefined });
    try {
      const result = json(unwrap(await this.remote.environment(request))) as Fields;
      if (generation !== this.environmentGeneration || this.disposed) return;
      if (result.status !== "committed") throw new ClientFailure({ code: "outcome_unknown", message: "Read environment application state and reconcile before another operation." });
      this.publish({ environmentBusy: false, environmentPending: undefined, environmentPreview: undefined, environmentResult: result, environmentUncertain: undefined });
      await this.readEnvironment();
    } catch (error) { if (generation === this.environmentGeneration) { const failure = failureOf(error); this.publish({ environmentBusy: false, error: failure, ...(!["outcome_unknown", "connection_lost"].includes(failure.code) ? { environmentUncertain: undefined } : {}) }); if (unauthorized(failure.code)) this.clear("denied", failure); } }
  }
  async approve(request: Fields): Promise<void> {
    const selected = this.state.selected;
    if (!this.state.owner || !selected || !this.state.connected || !this.state.watching || this.state.status !== "ready") return;
    const generation = this.lifetime;
    try {
      const approval = json(unwrap(await this.remote.approve({ ...request, project_id: selected.project_id }))) as Fields;
      if (generation === this.lifetime && !this.disposed) this.publish({ approval, error: undefined });
    } catch (error) { if (generation === this.lifetime) this.publish({ error: failureOf(error) }); }
  }
  prepare(action: string, payload: Fields): void {
    if (!this.canManage(action)) { this.publish({ error: { code: "not_authorized", message: "Reconnect and obtain this management capability before submitting." }, preview: undefined }); return; }
    const selected = this.state.selected;
    const initializing = action === "initialize";
    const request: Fields = { ...(!initializing ? { project_id: selected!.project_id } : {}), action, payload: json(payload), expected_revision: initializing ? "absent" : selected!.read_revision, operation_id: this.operationId() };
    this.publish({ preview: { request, project_id: initializing ? "" : selected!.project_id, authorization_epoch: initializing ? 0 : selected!.authorization_epoch, revision: initializing ? "absent" : selected!.read_revision }, error: undefined, result: undefined, outcome: undefined });
  }
  cancelPreview(): void { this.publish({ preview: undefined }); }
  async submit(): Promise<void> {
    const preview = this.state.preview, project = this.state.selected;
    const initializing = preview?.request.action === "initialize";
    if (!preview || !this.canManage(String(preview.request.action)) || !initializing && (!project || preview.project_id !== project.project_id
      || preview.authorization_epoch !== project.authorization_epoch || preview.revision !== project.read_revision)) {
      this.publish({ preview: undefined, error: { code: "preview_expired", message: "The project or permissions changed. Review a new preview." } }); return;
    }
    const generation = this.lifetime;
    const operation = String(preview.request.operation_id);
    // Claim the flag *before* publishing, so any answer that resolves while this call is in
    // flight is compared against the submit that actually owns it.
    this.activeSubmit = { operationId: operation, projectId: preview.project_id };
    this.publish({ submitting: true, uncertain_operation: operation, uncertain_project: preview.project_id, error: undefined });
    // Register the write *before* awaiting it, so an epoch notification that lands while
    // the call is pending is attributable to this operation and not to a foreign
    // revocation. Keyed by operation id and project: a second submit cannot inherit it.
    this.pendingWrite = { operationId: operation, projectId: preview.project_id };
    try {
      const result = unwrap(await this.remote.manage(preview.request));
      // The write's own effect can land before this call resumes: a pause/resume changes
      // the authorization epoch, the watch reports it, and `invalidate()` bumps `lifetime`
      // by design. That must still not discard the confirmation of the write that caused
      // it. Only a supersession of *this* operation's pending registration, or disposal,
      // may drop the answer.
      const superseded = this.disposed
        || (generation !== this.lifetime && !this.ownsPending(operation, preview.project_id));
      if (superseded) return;
      // Success is action-specific. A committing action must answer with a receipt naming
      // an immutable revision; `backup` must answer with a complete manifest and `restore`
      // with a verified read-only candidate. Anything else — a refusal-shaped value, a
      // truncated manifest, a bare `{status: "committed"}`, a writable "candidate" — is not
      // evidence of success, so it stays unconfirmed and the operation key is held for the
      // receipt path exactly as before. Nothing is fabricated here: the history outcomes
      // carry no revision because those operations commit none.
      const outcome = decodeActionResult(String(preview.request.action), result);
      if (outcome === undefined) throw new ClientFailure({ code: "outcome_unknown", message: "The archive did not confirm the operation. Read the operation receipt." });
      const committedRevision = outcome.kind === "committed" ? outcome.revision : undefined;
      // The commit is a fact, so it is recorded and shown. Keep every other field of the
      // registration too: an earlier notification may already have marked that authority
      // moved, and rebuilding this object from scratch would silently forget that.
      if (this.pendingWrite?.operationId === operation) {
        this.pendingWrite = { ...this.pendingWrite, ...(committedRevision === undefined ? {} : { committedRevision }) };
      }
      this.publish({ submitting: false, uncertain_operation: undefined, preview: undefined, page: undefined, result: json(result) as Fields, outcome });
      // Only a commit changes the authorization epoch, so only a commit may excuse the
      // result from being cleared by its own epoch notification.
      await this.refreshProjects({ ownWrite: outcome.kind === "committed" });
      // Read the registration *after* that await, never before it: the notification proving
      // authority moved may have arrived during the refresh, and that is exactly the arrival
      // order that was missed. Ownership is re-checked here too, so a supersession (another
      // project, a clear, disposal) that dropped the registration is never revalidated back
      // to life. The project is the operation's own, not whatever is selected now.
      //
      // `initialize` has no project to revalidate: the refresh above is already the
      // re-establishment, and a catalogue lookup for the empty id could only fail.
      if (preview.project_id !== "" && this.ownsChanged(operation, preview.project_id)) await this.revalidateAfterOwnWrite(preview.project_id, committedRevision);
    } catch (error) {
      if (generation !== this.lifetime || this.disposed) return;
      const failure = failureOf(error);
      if (unauthorized(failure.code)) { this.publish({ uncertain_operation: undefined }); this.clear("denied", failure); }
      else this.publish({ submitting: false, error: failure, ...(failure.code !== "outcome_unknown" && failure.code !== "connection_lost" ? { uncertain_operation: undefined } : {}) });
    } finally {
      // Scoped to this write only: a later epoch change is foreign again.
      if (this.pendingWrite?.operationId === operation) this.pendingWrite = undefined;
      // Release the busy flag only while this operation still owns it. An answer that arrives
      // after the operator moved on (project switch, disconnect, disposal) must not clear a
      // flag a *newer* submit now holds — that would re-enable the form while a write is still
      // in flight, and the newer submit's own release would then be a no-op.
      if (this.activeSubmit?.operationId === operation) {
        this.activeSubmit = undefined;
        this.publish({ submitting: false });
      }
    }
  }
  /** Whether the given write is still the one this controller has in flight. */
  private ownsPending(operationId: string, projectId: string): boolean {
    return this.pendingWrite?.operationId === operationId && this.pendingWrite.projectId === projectId;
  }
  /** Whether that same write is registered *and* authority has moved since it started. */
  private ownsChanged(operationId: string, projectId: string): boolean {
    return this.ownsPending(operationId, projectId) && this.pendingWrite?.authorityChanged === true;
  }
  /**
   * Re-establish current authority after authority moved while our own write was registered.
   *
   * The commit is a fact (the Host said so, and the revision is immutable), but that fact
   * does not prove this owner may still read the archive. So the catalogue is read again
   * and, if the project is still listed, the view is re-read under the fresh epoch. If it
   * is gone, the Client says access changed and shows nothing protected — it does not
   * keep a dead selection. No `manage` call is made: recovery never risks a second write.
   */
  private async revalidateAfterOwnWrite(projectId: string, committedRevision: string | undefined): Promise<void> {
    const generation = this.lifetime;
    try {
      const owner = decodeOwner(await this.remote.projects({}));
      if (generation !== this.lifetime || this.disposed) return;
      // The operation's own project, never whatever is selected now: an invalidation clears
      // the selection, and a later selection would make this revalidate — and potentially
      // show — the wrong project. A supersession during the await bumps the lifetime and
      // returns above, so a late answer cannot restore an abandoned project either.
      const current = owner.projects.find(item => item.project_id === projectId);
      if (current === undefined) {
        this.publish({ owner, projects: owner.projects, selected: undefined, status: "denied", watching: false,
          recovery: "denied", recoveryError: { code: "not_authorized", message: "This archive is no longer available to this owner. The committed revision was recorded." } });
        return;
      }
      // `error` is cleared too: the denial banner was raised when authority moved, and it is
      // stale the moment access is re-established. On this path there is no later refresh to
      // clear it, so leaving it set renders "ready" and an `authorization_changed` alert at
      // the same time.
      this.publish({ owner, projects: owner.projects, selected: current, status: "ready", watching: this.state.watching,
        recovery: "settled", recoveryError: undefined, error: undefined,
        ...(committedRevision === undefined ? {} : { newer_revision: committedRevision }) });
      if (!this.watchHandle) this.startWatch(current);
    } catch (error) {
      if (generation !== this.lifetime || this.disposed) return;
      const failure = failureOf(error);
      if (unauthorized(failure.code)) {
        this.publish({ status: "denied", projects: [], owner: undefined, selected: undefined, watching: false,
          recovery: "denied", recoveryError: failure });
        return;
      }
      this.publish({ recoveryError: failure });
    }
  }
  /**
   * Settle an unconfirmed write by reading its receipt **under current authority**.
   *
   * The operation key is non-sensitive and survives a revocation, so it is never dropped
   * just because the archive moved to `denied`. What must not happen is reading the
   * receipt and accepting its payload without first re-establishing that this owner,
   * session and project are currently allowed to see it — that would be a check-then-
   * unprotected-publish, and it would let an external revocation leak protected data.
   *
   * The state machine is: revalidate (fresh owner catalogue + epoch for this exact
   * project) → if current access is refused, keep the key and say so → otherwise read the
   * receipt and accept only `committed` for this operation → then read the view again so
   * content is shown from a snapshot taken under current authority. No `manage` call is
   * ever issued here: recovery must not risk a second write.
   */
  async receipt(): Promise<void> {
    const operation = this.state.uncertain_operation;
    const projectId = this.state.uncertain_project;
    if (operation === undefined || projectId === undefined) return;
    if (!this.state.connected || this.disposed) return;
    const generation = this.lifetime;
    this.publish({ recovery: "revalidating", recoveryError: undefined });
    try {
      const owner = decodeOwner(await this.remote.projects({}));
      if (generation !== this.lifetime || this.disposed) return;
      const current = owner.projects.find(item => item.project_id === projectId);
      if (current === undefined) {
        // Current authority does not include this project at all. The key is kept so that
        // refreshing or selecting the project again can still settle it; nothing is shown.
        this.publish({ owner, projects: owner.projects, selected: undefined, status: "denied", watching: false,
          recovery: "denied", recoveryError: { code: "not_authorized", message: "This project is not currently available to this owner. The operation key is kept." } });
        return;
      }
      // Fresh epoch/authority for the same project, adopted before anything is read.
      const selected = current;
      const page = decodePage(await this.remote.query({ kind: "receipt", project_id: projectId, operation_id: operation }));
      if (generation !== this.lifetime || this.disposed) return;
      // Re-check after the await: the authority may have moved again while reading.
      const committed = page.items.find(item => item.operation_id === operation && item.status === "committed");
      this.publish({ owner, projects: owner.projects, selected, status: "ready", watching: this.state.watching,
        page, recovery: "settled",
        ...(committed === undefined
          ? { recoveryError: { code: "outcome_unknown", message: "The Host has no committed receipt for this operation yet. The key is kept; nothing was re-sent." } }
          : { uncertain_operation: undefined, uncertain_project: undefined, preview: undefined, result: committed, recoveryError: undefined,
            // The receipt is the commit fact under current authority. It names the revision but
            // not the action, so the action stays absent rather than being guessed from the key.
            outcome: { kind: "committed", ...(typeof committed.action === "string" ? { action: committed.action } : {}), revision: String(committed.committed_revision) } }) });
      if (committed !== undefined && !this.watchHandle) this.startWatch(selected);
    } catch (error) {
      if (generation !== this.lifetime || this.disposed) return;
      const failure = failureOf(error);
      // A refusal is not a licence to show anything: keep the key, report the phase, and
      // let the user refresh or select another project to revalidate.
      if (unauthorized(failure.code)) {
        this.publish({ status: "denied", projects: [], owner: undefined, selected: undefined, watching: false,
          recovery: "denied", recoveryError: failure });
        return;
      }
      this.publish({ recovery: "awaiting", recoveryError: failure });
    }
  }
  /**
   * Read the owner-visible grant identities from the Host.
   *
   * `revoke` needs the exact opaque grant id, and no other owner surface names one;
   * `diagnose` is the Host's own answer, so the Client lists what the archive
   * actually holds instead of asking an operator to guess. This is a read: it
   * commits nothing and needs no preview.
   */
  async grants_(): Promise<void> {
    const project = this.state.selected;
    if (!project || !this.state.connected || !this.canManage("diagnose")) return;
    const generation = this.lifetime;
    try {
      const value = json(unwrap(await this.remote.manage({ project_id: project.project_id, action: "diagnose", payload: { scope: "archive" }, expected_revision: project.read_revision, operation_id: this.operationId() }))) as Fields;
      if (generation !== this.lifetime || this.disposed) return;
      if (!Array.isArray(value.grant_ids)) throw new ClientFailure({ code: "invalid_response", message: "The archive returned no grant inventory." });
      const grants = (value.grant_ids as unknown[]).filter(record).map(item => json(item) as Fields);
      this.publish({ grants, error: undefined });
    } catch (error) {
      if (generation !== this.lifetime || this.disposed) return;
      const failure = failureOf(error);
      if (unauthorized(failure.code)) this.clear("denied", failure); else this.publish({ error: failure });
    }
  }
  /**
   * Read the deployment's declared replica destinations.
   *
   * `storage_unavailable` is a *state*, not an error: this Host declaring no
   * destinations means network replication is not configured, and the UI must say
   * that instead of showing an empty picker a user would try to fill by guessing a
   * key. Any other refusal is a real failure and is surfaced as one.
   */
  async readDestinations(): Promise<void> {
    if (!this.state.connected || !this.state.owner || this.disposed) return;
    const generation = this.lifetime;
    try {
      const destinations = decodeDestinations(await this.remote.destinations({}));
      if (generation !== this.lifetime || this.disposed) return;
      this.publish({ destinations, destinationsState: "available", error: undefined });
    } catch (error) {
      if (generation !== this.lifetime || this.disposed) return;
      const failure = failureOf(error);
      if (failure.code === "storage_unavailable") {
        this.publish({ destinations: [], destinationsState: "unconfigured", error: undefined });
        return;
      }
      if (unauthorized(failure.code)) this.clear("denied", failure);
      else this.publish({ destinationsState: undefined, error: failure });
    }
  }
  /**
   * Publish the native Workspace choices.
   *
   * Called from the registry seam on service arrival, list change, removal and
   * replacement. It has to go through `publish` rather than being computed inside the
   * slot's `inject()` thunk: that thunk is evaluated once per registration, so a registry
   * arriving after the panel mounted would update the value but never re-render, and a
   * user would keep seeing "no native Workspace" on a Host that has one.
   * @param value - the current choices, or undefined when no registry is available.
   */
  setWorkspaces(value: Snapshot["workspaces"]): void { this.publish({ workspaces: value }); }
  dispose(): void { ++this.environmentGeneration; this.pendingWrite = undefined; this.activeSubmit = undefined; this.stopWatch(); ++this.lifetime; ++this.request; ++this.catalogRequest; this.state = initial(); this.disposed = true; this.listeners.clear(); }
}
