/**
 * Derive a session's archive project, or say precisely why it cannot be derived.
 *
 * Why per session, not per panel: the surface is a conversation-view tab, one occurrence per
 * session, and two sessions can be accounted to different native Workspaces. A single
 * "current project" selection would show one session's archive in another session's tab.
 *
 * The join is by identity, never by directory: a session's `cwd` and a Workspace's `path` are
 * *strings*, and the Host canonicalises paths and revalidates membership through its own
 * registry. Two equal path strings prove nothing — a copied, renamed or symlinked directory
 * shares a string without being the same Workspace, and one Workspace can be spelled two
 * ways. So this module reads exactly one membership fact, `WorkspaceRow.sessionIds`, and one
 * descriptor fact, `binding.native_workspace_ref`. It deliberately does not compare
 * `binding.canonical_address` or `path`, even when the caller hands them over: the Host's own
 * resolution (`Store.resolve`) matches on `nativeWorkspaceRef` + `worldIdentity`, so a path is
 * not identity and an address mismatch is not evidence of a different Workspace.
 *
 * What it refuses to do, on purpose:
 * - It does not guess when the Host is older. If no catalogue row carries a descriptor, no
 *   filter can distinguish "nothing is bound" from "this Host cannot say", so the answer is
 *   `unsupported` and the panel must ask for an upgraded Host rather than assert an empty
 *   workspace or invent a binding.
 * - It does not ask the user. Exactly one case legitimately needs a user: `ambiguous`, where
 *   more than one project claims the same Workspace. Every other case is a statement of fact.
 * - It does not resolve a subagent's inherited project. Walking `parentSessionId` to a root is
 *   a different lookup with different failures; host accounting lists root sessions in
 *   `sessionIds`, so a listed session resolves here unchanged.
 *
 * Both inputs are read from `unknown` on purpose. The registry seam types its rows as
 * `readonly unknown[]` and the decoded project card carries no descriptor at all yet, so a
 * narrow parameter type would force every caller to cast — which is exactly how a future wire
 * change would silently stop being checked. Rows are narrowed field by field, here.
 *
 * Pure: no React, no Cordis, no I/O, no clock. The same inputs always give the same answer, so
 * a panel can re-run it on every render instead of caching a resolved project.
 *
 * @module adapters/dsh/client/session-project
 */

/** The membership facts this module reads from one native Workspace row. */
export interface WorkspaceRow {
  readonly workspaceId?: string;
  /** Canonical host directory. Display only — never joined on. */
  readonly path?: string;
  readonly title?: string;
  /** The only membership fact trusted here. */
  readonly sessionIds?: readonly string[];
}

/**
 * One project row's active-binding descriptor, exactly as `decodeBindingDescriptor` emits it.
 *
 * `active` is the literal `true`: the Host omits the whole descriptor when no single binding
 * is active, so a descriptor that is present already asserts it. A `false` here is a corrupt
 * row, not a state — `decodeBindingDescriptor` refuses it at the wire, so it cannot arrive.
 */
export interface ProjectBindingDescriptor {
  /** The native Workspace the project's active binding names. The identity we match. */
  readonly native_workspace_ref: string;
  /** Canonical address of the bound Workspace. Deliberately unused — see the module note. */
  readonly canonical_address: string;
  readonly active: true;
}

/** The decoded project-catalogue row this module reads. */
export interface ProjectRow {
  readonly project_id?: string;
  /** A binding exists and was named before descriptors existed. Never joined on. */
  readonly binding_id?: string;
  /** Absent means "this Host cannot say", or "no single active binding". Never guessed. */
  readonly binding?: ProjectBindingDescriptor;
}

/** The registry snapshot the caller supplies. Rows are narrowed by `workspaceOfSession`. */
export interface WorkspaceSnapshot {
  readonly items?: readonly unknown[];
}

/** The decoded catalogue the caller supplies. Rows are narrowed by `resolveSessionProject`. */
export interface ProjectCatalogue {
  readonly projects?: readonly unknown[];
}

/**
 * What can be said about a session's project.
 *
 * Each variant is a different sentence, a different recovery action, and — for five of the
 * six — not a question for the user. Named exactly as the design calls them.
 */
export type SessionProject =
  | { readonly kind: "no-session" }
  | { readonly kind: "no-workspace" }
  | { readonly kind: "unbound" }
  | { readonly kind: "bound"; readonly projectId: string }
  | { readonly kind: "ambiguous"; readonly projectIds: readonly string[] }
  | { readonly kind: "unsupported" };

/** The three inputs, named so a caller cannot pass them in the wrong order. */
export interface SessionProjectInput {
  /** The slot's session identity; absent in a `session-maybe` occurrence. */
  readonly sessionId?: string;
  readonly workspaces: WorkspaceSnapshot;
  readonly catalogue: ProjectCatalogue;
}

/** The registry face this module can read a snapshot from, structurally. */
export interface WorkspaceSnapshotSource {
  readonly list?: { getSnapshot?(): { readonly items?: readonly unknown[] } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

/**
 * Read the current registry rows as a snapshot, without a controller or a Cordis context.
 *
 * The controller's published `workspaces` value carries only the picker's `{workspace_id,
 * title, path}` choices — it drops `sessionIds` — so a panel that derives its project cannot
 * use it. This returns the rows the registry actually holds, or an empty snapshot when the
 * service is absent (an uncomposed Client), which resolves to `no-workspace` rather than
 * throwing.
 * @param registry - the native registry service, or undefined when not composed.
 * @returns a snapshot `resolveSessionProject` accepts.
 */
export function workspaceSnapshot(registry: WorkspaceSnapshotSource | undefined): WorkspaceSnapshot {
  if (registry === undefined || typeof registry.list?.getSnapshot !== "function") return { items: [] };
  const snapshot = registry.list.getSnapshot();
  return { items: Array.isArray(snapshot.items) ? snapshot.items : [] };
}

/**
 * The native Workspace a session is accounted to — registry membership, not a path.
 *
 * A session listed by two rows is a registry defect the Host's own identity rule refuses; this
 * returns the first in registry order so the answer stays deterministic instead of depending
 * on which row a caller happens to inspect first.
 * @param sessionId - the session to look up.
 * @param snapshot - the registry rows.
 * @returns the matching row, or undefined when no row accounts for the session.
 */
export function workspaceOfSession(sessionId: string | undefined, snapshot: WorkspaceSnapshot): WorkspaceRow | undefined {
  if (!isText(sessionId)) return undefined;
  const items = Array.isArray(snapshot.items) ? snapshot.items : [];
  for (const item of items) {
    if (!isRecord(item) || !Array.isArray(item.sessionIds)) continue;
    if (!item.sessionIds.includes(sessionId)) continue;
    return { workspaceId: isText(item.workspaceId) ? item.workspaceId : undefined, path: isText(item.path) ? item.path : undefined, title: isText(item.title) ? item.title : undefined, sessionIds: item.sessionIds.filter(isText) };
  }
  return undefined;
}

/**
 * The one place the Host's descriptor field names are read.
 *
 * The wire shape is `row.binding.native_workspace_ref` (`ProjectBindingDescriptor`, snake_case,
 * as `decodeBindingDescriptor` emits it). There is deliberately **no** fallback to a flat
 * camelCase `row.nativeWorkspaceRef`: no Host ever sends that spelling, so accepting it would
 * be dead code that turns wire drift — a renamed field — into a silent "not bound" instead of
 * the `unsupported` it deserves to be.
 *
 * `binding.active` is not consulted here. A present descriptor already means active (the Host
 * omits the whole descriptor when no single binding is active), and `active: false` cannot
 * reach this function: `decodeBindingDescriptor` refuses it as a corrupt row before it is
 * decoded. Re-deriving activity from the field would imply a state the contract says is
 * unrepresentable.
 *
 * A descriptor whose `native_workspace_ref` is empty or absent cannot name a Workspace, so it
 * is reported as absent — the caller then fails closed (`unsupported`) rather than matching on
 * `undefined === undefined`.
 * @param row - one catalogue row.
 * @returns the native Workspace ref, or undefined when the row carries no usable descriptor.
 */
function workspaceRefOf(row: Record<string, unknown>): string | undefined {
  const binding = row.binding;
  if (!isRecord(binding)) return undefined;
  return isText(binding.native_workspace_ref) ? binding.native_workspace_ref : undefined;
}

/** Whether a row carries a descriptor object at all, usable or not. */
function hasDescriptor(row: Record<string, unknown>): boolean {
  return isRecord(row.binding);
}

/**
 * Resolve one session's project.
 *
 * Fails closed at every gap: an unreadable catalogue is `unsupported`, an unlisted session is
 * `no-workspace`, an unmatched catalogue is `unbound` — never a "best guess" id the Host would
 * then refuse, because a wrong id reads to a user as an authorization failure.
 * @param input - session identity, registry snapshot, decoded catalogue.
 * @returns the discriminated verdict; never throws.
 */
export function resolveSessionProject(input: SessionProjectInput): SessionProject {
  const sessionId = input.sessionId;
  if (!isText(sessionId)) return { kind: "no-session" };
  const workspace = workspaceOfSession(sessionId, input.workspaces);
  if (workspace === undefined) return { kind: "no-workspace" };
  // An absent list is "this Host cannot say", which is a different statement from an empty
  // one ("this Host says there are none"). Only the second can support `unbound`.
  const rows = input.catalogue.projects;
  if (!Array.isArray(rows)) return { kind: "unsupported" };
  if (rows.length === 0) return { kind: "unbound" };
  const records = rows.filter(isRecord);
  // Keyed on "no row carries a descriptor object at all", not on the old flat field name. A
  // row that carries only `binding_id` is a Host of the descriptor-less era: it can say it has
  // a binding but not which Workspace it names, so the Client cannot prove "unbound" either.
  // That distinction is the whole point — `unsupported` means "cannot tell", `unbound` means
  // "the Host told us there is none".
  if (!records.some(hasDescriptor)) return { kind: "unsupported" };
  // A descriptor object that names no Workspace is a corrupt row (the wire decoder refuses
  // that shape, so it can only arrive from a hand-built input). Fail closed rather than
  // skipping it: a skipped row would silently turn a disagreement into "not bound here".
  if (!records.every(row => !hasDescriptor(row) || workspaceRefOf(row) !== undefined)) return { kind: "unsupported" };
  const workspaceId = workspace.workspaceId;
  if (!isText(workspaceId)) return { kind: "unsupported" };
  const projectIds: string[] = [];
  for (const row of records) {
    // Identity is the native Workspace ref alone. `binding.canonical_address` is not compared:
    // the Host resolves on `nativeWorkspaceRef` + `worldIdentity` (`Store.resolve`), so the
    // address is metadata about the same binding, not a second identity, and requiring it to
    // match would reject a project the Host itself would resolve.
    if (workspaceRefOf(row) !== workspaceId) continue;
    const projectId = row.project_id;
    if (!isText(projectId)) return { kind: "unsupported" };
    if (!projectIds.includes(projectId)) projectIds.push(projectId);
  }
  if (projectIds.length === 0) return { kind: "unbound" };
  if (projectIds.length > 1) return { kind: "ambiguous", projectIds };
  return { kind: "bound", projectId: projectIds[0]! };
}
