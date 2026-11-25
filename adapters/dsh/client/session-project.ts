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
 * - It does not confuse **a statement** with **ignorance**. One catalogue row says one of
 *   four things: a descriptor (exactly one active binding, naming a Workspace); `binding:
 *   null` (no *single* active binding — `binding_state` says whether none or several);
 *   nothing at all (a Host older than the field); or something self-contradictory. Only a row
 *   that says nothing is unreadable, and a catalogue in which *every* row says nothing is
 *   `unsupported`. Collapsing `null` into absence made a genuinely unbound project render as
 *   "this Host cannot say", hiding the owner's bootstrap path behind an upgrade message.
 * - It does not attribute a project it was not given a Workspace reference for. A project
 *   with **several** active bindings is `binding_ambiguous` on the Host, and the wire never
 *   carries those refs, so such a row might name this session's Workspace and might not. It
 *   may therefore neither be matched nor dismissed: unless two other projects already claim
 *   the workspace (a definite ambiguity either way), the answer is `unsupported` with reason
 *   `unattributable-candidate` instead of confidently showing a *different* project.
 * - It does not ask the user. Exactly one case legitimately needs a user: `ambiguous`, where
 *   more than one project claims the same Workspace. Every other case is a statement of fact.
 *   A user's answer arrives as {@link SessionProjectInput.chosen}, and it can only pick one
 *   of the ids the derivation itself already named — never invent or override a candidate.
 * - It does not resolve a subagent's inherited project. Walking `parentSessionId` to a root is
 *   a different lookup with different failures; host accounting lists root sessions in
 *   `sessionIds`, so a listed session resolves here unchanged.
 *
 * Both inputs are read from `unknown` on purpose. The registry seam types its rows as
 * `readonly unknown[]` and the decoded project card is structurally compatible rather than
 * imported, so a narrow parameter type would force every caller to cast — which is exactly how
 * a future wire change would silently stop being checked. Rows are narrowed field by field,
 * here.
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
 * `active` is the literal `true`: the Host sends `null` instead of a descriptor when no single
 * binding is active, so a descriptor that is present already asserts it. A `false` here is a
 * corrupt row, not a state — `decodeBindingDescriptor` refuses it at the wire.
 */
export interface ProjectBindingDescriptor {
  /** The native Workspace the project's active binding names. The identity we match. */
  readonly native_workspace_ref: string;
  /** Canonical address of the bound Workspace. Deliberately unused — see the module note. */
  readonly canonical_address: string;
  readonly active: true;
}

/** Which of the three `binding` states a row is in, as `ProjectSummary.binding_state` sends it. */
export type ProjectBindingState = "active" | "none" | "multiple";

/** The decoded project-catalogue row this module reads. */
export interface ProjectRow {
  readonly project_id?: string;
  /** A binding exists and was named before descriptors existed. Never joined on. */
  readonly binding_id?: string;
  /**
   * The row's statement about attribution, in three states.
   *
   * - a descriptor — one active binding, naming a Workspace; joinable.
   * - `null` — the Host says there is no *single* active binding (see `binding_state`).
   * - absent — a Host older than the field: it cannot say, and neither can this module.
   */
  readonly binding?: ProjectBindingDescriptor | null;
  /** Present with `binding`, and the only way to tell `null`'s "none" from "several". */
  readonly binding_state?: ProjectBindingState;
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
 * Why a derivation could not be made. Carried on `unsupported` so the pane can mark the state.
 *
 * - `no-catalogue` — no catalogue has been read at all (first render, or the connection
 *   dropped and the controller cleared it). This is *ignorance about the read*, not the Host
 *   saying anything, and the shell answers it by keeping the last profile it did derive.
 * - `host-cannot-say` — every row is from a Host older than the descriptor; nothing is
 *   readable, so "unbound" cannot be proven.
 * - `unreadable` — a row contradicts itself (a descriptor with no workspace ref, `active:
 *   true` beside `binding_state: "none"`, an unknown state literal), or the registry row has
 *   no identity to match. Fail closed: a repaired row would point the tab at an archive the
 *   Host never named.
 * - `unattributable-candidate` — a project with several active bindings might name this
 *   session's Workspace, and the wire does not carry the refs to decide. Attributing another
 *   project would be a claim this Client cannot support.
 */
export type UnsupportedReason = "no-catalogue" | "host-cannot-say" | "unreadable" | "unattributable-candidate";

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
  | { readonly kind: "unsupported"; readonly reason: UnsupportedReason };

/** The inputs, named so a caller cannot pass them in the wrong order. */
export interface SessionProjectInput {
  /** The slot's session identity; absent in a `session-maybe` occurrence. */
  readonly sessionId?: string;
  readonly workspaces: WorkspaceSnapshot;
  readonly catalogue: ProjectCatalogue;
  /**
   * The user's answer to an `ambiguous` derivation: a project id they picked.
   *
   * Deliberately an *override layered on top*, not a fourth source of truth: it is honoured
   * only when the derivation itself returned `ambiguous` and the id is one of the ids in that
   * verdict. A stale id (the project disappeared, the workspace changed, a rebind made the
   * catalogue say something else) therefore changes nothing, which is what lets the shell
   * keep the choice in component state and re-derive on every render without invalidating
   * anything by hand.
   */
  readonly chosen?: string;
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
 * What one catalogue row says, before any Workspace is compared.
 *
 * The four spoken cases and the two unreadable ones are kept apart here rather than inline in
 * the resolver because the difference between "this row says none" and "this row says
 * several" is exactly the difference between `unbound` and `unattributable-candidate`, and a
 * reader should be able to see it in one place.
 */
type RowReading =
  /** A usable descriptor: one active binding, naming `workspaceRef`. */
  | { readonly kind: "describes"; readonly workspaceRef: string }
  /** The row states there is no single active binding, and not that there are several. */
  | { readonly kind: "states-none" }
  /** The row states several active bindings: it may or may not name this Workspace. */
  | { readonly kind: "states-several" }
  /** The row carries no `binding` key at all: a Host older than the descriptor. */
  | { readonly kind: "silent" }
  /** The row contradicts itself or the contract; nothing it says can be trusted. */
  | { readonly kind: "corrupt" };

const BINDING_STATES: readonly string[] = ["active", "none", "multiple"];

/**
 * Classify one row without guessing.
 *
 * The rules, each of which would otherwise become a wrong project in a tab:
 *
 * 1. A `binding_state` this Client does not know is unreadable, not "ignore it" — a fourth
 *    state would change whether a candidate exists, and silence is not a licence to dismiss
 *    it.
 * 2. A descriptor must name a Workspace. An empty or absent `native_workspace_ref` cannot be
 *    matched, so the row fails closed instead of being skipped (a skipped row would silently
 *    turn a disagreement into "not bound here").
 * 3. `binding: null` means "no single active binding". With `binding_state: "multiple"` that
 *    is a real candidate this join cannot attribute; with `"none"` or with no state at all
 *    (a Host that implements the statement but not the discriminator) it is not a candidate —
 *    a Host never sends a *second* binding while declining to mention it.
 * 4. `binding_state` without `binding` is a shape no Host emits: one side is mid-upgrade or
 *    corrupt, and neither reading is safe.
 * @param row - one catalogue row, already narrowed to a record.
 * @returns the row's reading.
 */
function readingOf(row: Record<string, unknown>): RowReading {
  const binding = row.binding;
  const state = row.binding_state;
  if (state !== undefined && (typeof state !== "string" || !BINDING_STATES.includes(state))) return { kind: "corrupt" };
  if (binding === undefined) return state === undefined ? { kind: "silent" } : { kind: "corrupt" };
  if (binding === null) {
    if (state === "active") return { kind: "corrupt" };
    return state === "multiple" ? { kind: "states-several" } : { kind: "states-none" };
  }
  if (!isRecord(binding)) return { kind: "corrupt" };
  // `active: false` cannot arrive through `decodeBindingDescriptor`; a hand-built input that
  // carries it is refused rather than read as "not active", which is a state the contract
  // says is unrepresentable.
  if (binding.active !== undefined && binding.active !== true) return { kind: "corrupt" };
  if (state === "none" || state === "multiple") return { kind: "corrupt" };
  const ref = binding.native_workspace_ref;
  return isText(ref) ? { kind: "describes", workspaceRef: ref } : { kind: "corrupt" };
}

/**
 * Whether a user's answer still applies, given the *unassisted* derivation.
 *
 * This is the invalidation rule, kept next to the resolver so the shell cannot invent a second
 * one: a choice survives only while the derivation is still `ambiguous` **and** still names the
 * chosen id. Written as a usable-value function (not a boolean) so the shell can hold the choice
 * in state and let this function decide, render after render, instead of tracking which event
 * invalidated it — the state that would otherwise go stale is the derivation itself.
 * @param project - the derivation without the choice.
 * @param chosen - a project id the user picked earlier, if any.
 * @returns `chosen` when it still applies, otherwise `undefined`.
 */
export function retainChoice(project: SessionProject, chosen: string | undefined): string | undefined {
  return project.kind === "ambiguous" && chosen !== undefined && project.projectIds.includes(chosen) ? chosen : undefined;
}

/**
 * Resolve one session's project.
 *
 * Fails closed at every gap: an unreadable catalogue is `unsupported`, an unlisted session is
 * `no-workspace`, a catalogue whose rows name no project for this Workspace is `unbound` —
 * never a "best guess" id the Host would then refuse, because a wrong id reads to a user as an
 * authorization failure.
 *
 * A row that says nothing is not joinable, and a catalogue in which *every* row says nothing
 * cannot answer at all. A mixed catalogue (some rows described, some silent) is not a shape a
 * single Host version emits; its described rows still answer the question, which is why one
 * legacy row beside a described one does not make the whole answer `unsupported`.
 * @param input - session identity, registry snapshot, decoded catalogue, optional choice.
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
  if (!Array.isArray(rows)) return { kind: "unsupported", reason: "no-catalogue" };
  const verdict = resolveRows(rows, workspace);
  // The user's answer is layered on top, and only ever selects one of the ids this
  // derivation already named. A stale id is ignored, so the shell can hold it in state and
  // let the next derivation decide whether it still applies.
  return verdict.kind === "ambiguous" && isText(input.chosen) && verdict.projectIds.includes(input.chosen)
    ? { kind: "bound", projectId: input.chosen }
    : verdict;
}

/** The catalogue half of {@link resolveSessionProject}, split out so the choice cannot leak. */
function resolveRows(rows: readonly unknown[], workspace: WorkspaceRow): SessionProject {
  if (rows.length === 0) return { kind: "unbound" };
  const records = rows.filter(isRecord);
  const readings = records.map(readingOf);
  if (readings.some(reading => reading.kind === "corrupt")) return { kind: "unsupported", reason: "unreadable" };
  // Every row from a pre-descriptor Host: nothing here can prove "no project is bound".
  if (readings.every(reading => reading.kind === "silent")) return { kind: "unsupported", reason: "host-cannot-say" };
  const workspaceId = workspace.workspaceId;
  if (!isText(workspaceId)) return { kind: "unsupported", reason: "unreadable" };
  const projectIds: string[] = [];
  for (let index = 0; index < records.length; index += 1) {
    const reading = readings[index]!;
    // Identity is the native Workspace ref alone. `binding.canonical_address` is not compared:
    // the Host resolves on `nativeWorkspaceRef` + `worldIdentity` (`Store.resolve`), so the
    // address is metadata about the same binding, not a second identity, and requiring it to
    // match would reject a project the Host itself would resolve.
    if (reading.kind !== "describes" || reading.workspaceRef !== workspaceId) continue;
    const projectId = records[index]!.project_id;
    // A row can name the Workspace and still omit its project id. That is unreadable, never a
    // candidate and never "nothing here", so it ends the derivation rather than being skipped.
    if (!isText(projectId)) return { kind: "unsupported", reason: "unreadable" };
    if (!projectIds.includes(projectId)) projectIds.push(projectId);
  }
  const unattributable = readings.some(reading => reading.kind === "states-several");
  // One project definitely names this workspace, but a project with several active bindings
  // might name it too. The Host would answer `binding_ambiguous`; this Client may not answer
  // `bound`. (Two definite matches are ambiguous either way, so the picker stays legitimate.)
  if (unattributable && projectIds.length < 2) return { kind: "unsupported", reason: "unattributable-candidate" };
  if (projectIds.length === 0) return { kind: "unbound" };
  if (projectIds.length > 1) return { kind: "ambiguous", projectIds };
  return { kind: "bound", projectId: projectIds[0]! };
}
