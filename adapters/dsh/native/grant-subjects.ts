/**
 * Which native Sessions an owner may name as a **grant subject**, and what root it may
 * state for each.
 *
 * Free of `@deepseek-ai/*` imports so the identity rules are testable without a DSH
 * install; `native/product.ts` binds them to the real services.
 *
 * ## The identity that actually matters
 *
 * A session `ActorIdentity` is the pair `(sessionId, rootSessionId)`, and the policy
 * compares it with `sameActor` by key. So a wrong root produces a grant that silently
 * authorizes **nobody** — the failure this module exists to prevent.
 *
 * ## Why the root is proved, not walked
 *
 * The obvious implementation — follow `header.parentSession` upward — is wrong, and the
 * official code says so in two independent places:
 *
 * 1. `SessionHeader.parentSession` is documented as *"Direct creator of a subagent
 *    Session. Ordinary forks omit this field; historical ordinary forks may retain their
 *    source id here. **Presence alone does not classify a Session as a subagent**"*. A
 *    historical fork therefore has a parent-looking field that is not a delegation
 *    parent, and following it invents an ancestry.
 * 2. `dsh-session-query`'s own `traceSession` walks `parentSession` with no origin or
 *    depth gate at all, so its "root" is likewise wrong for a fork. It is a lineage
 *    viewer, not an identity resolver, and this module does not use it.
 *
 * The separation is instead made by the **canonical catalog**, the same fact the
 * delegation list is built from. `subagentCatalog` is documented as *"Direct children in
 * parent catalog event order, **excluding fork-inherited facts**"*. So:
 *
 * > S is a genuine delegation child of P **iff** S appears in P's own catalog.
 *
 * That single test decides everything. A fork never appears in its source's catalog, so a
 * fork is its own root without anyone reasoning about depth or `origin` at all. A subagent
 * child does appear, so the walk continues upward. Nothing is inferred from
 * `parentSession` presence, and nothing depends on `delegationDepth` bookkeeping.
 *
 * `origin` and `delegationDepth` are therefore **not** used to classify anything here.
 * That is deliberate: released v0/v1 headers require `delegationDepth` but may omit
 * `origin` entirely (`dsh-session-format-v0-to-v1`'s `HEADER_REQUIRED` / `HEADER_OPTIONAL`),
 * so a rule keyed on either field would either drop legitimate legacy children or accept
 * a fabricated tree. The catalog is the durable fact that holds for every generation.
 *
 * ## Two sources, one answer
 *
 * A candidate is read from a live Agent when one exists, otherwise from the persisted
 * Session through `observeSession` — a header/projection read that **does not resume or
 * load the Agent**. When both are available the live `rootOf` is the reference answer and
 * a disagreement drops the candidate, because two official services disagreeing means the
 * identity cannot be stated confidently.
 *
 * ## What is deliberately not here
 *
 * - No ancestor ever becomes a candidate: the visible set is fixed by Workspace accounting
 *   and the walk only reads, never widens. An ancestor outside that accounting is still
 *   *readable* as evidence, which is the difference between "not offered" and "unknown".
 * - No caller-supplied value is trusted; every input is a Host fact.
 * - Listing grants nothing. `grant` still runs the existing policy check.
 *
 * @module adapters/dsh/native/grant-subjects
 */
import { grantSubjectView, type GrantSubjectCandidate } from "../../../modules/ensemble/contracts.ts";

/**
 * What the official live-root accessor said about one Agent.
 *
 * The three arms are derived from `rootOf`'s own contract, never from message text:
 *
 * - `root` — it returned a root. A genuine reference answer, so a disagreement with the
 *   catalog is a real conflict.
 * - `no-owner` — it threw `SubagentError` with `code === "UNAUTHORIZED"`. Its documented
 *   meaning is "no active runtime owner": a settled activation keeps its registry handle
 *   (`agents.get` still answers) but has no live tree to report. Not a contradiction, so the
 *   catalog proof stands.
 * - `fault` — it threw anything else (corrupt projection, missing seq). An infrastructure
 *   failure, not a lifecycle fact, so it must not be silently read as "not live".
 */
export type LiveRoot =
  | { readonly kind: "root"; readonly rootSessionId: string }
  | { readonly kind: "no-owner" }
  | { readonly kind: "fault" };

/** One live native agent, as far as listing needs to know it. */
export interface NativeAgentLike {
  readonly id: string;
  readonly status?: string;
  readonly session?: {
    readonly id?: string;
    readonly title?: unknown;
    readonly name?: unknown;
    readonly header?: { readonly parentSession?: string; readonly origin?: "subagent"; readonly delegationDepth?: number };
  };
}

/** One Session as the Host describes it: its header plus its own catalog of children. */
export interface SessionView {
  readonly header: {
    readonly id: string;
    readonly parentSession?: string;
    readonly origin?: "subagent";
    readonly delegationDepth?: number;
    readonly title?: unknown;
  };
  /**
   * This Session's **catalog** children, with their recorded mode.
   *
   * `subagentCatalog` excludes fork-inherited facts — the fold skips any
   * `subagent/catalog` event at `seq < inheritedEventCount`, so a fork's inherited
   * catalog is never counted. A fork of this Session is therefore absent.
   *
   * `mode` matters: an `external` row records an execution the provider ran **without a
   * local child Session**, so it names an id that no local Session backs. Treating such a
   * row as a delegation edge would send the walk to an id that cannot be observed.
   */
  readonly children: readonly { readonly id: string; readonly mode: string }[];
}

/** The native services this gatherer reads. */
export interface GrantSubjectRuntime {
  /** Workspace accounting: the visibility filter that already governs source binding. */
  readonly workspaces?: { list(): readonly { readonly id: string; readonly sessionIds?: readonly string[] }[] };
  /** Live agent lookup by session id. */
  readonly agents?: { get(id: string): NativeAgentLike | undefined };
  /**
   * Observe one Session without loading its Agent.
   *
   * Resolves `undefined` when the Session is unknown or unreadable; the caller must treat
   * that as "no evidence" and drop, never as "therefore it is a root".
   */
  readonly observe?: (sessionId: string, signal: AbortSignal) => Promise<SessionView | undefined>;
  /**
   * The official live tree root for an Agent (`SubagentRuntime.rootOf`).
   *
   * The answer is **tri-state from the function's own contract**, never from message text:
   *
   * - it returns a root -> `root`, and a disagreement with the catalog is a real conflict;
   * - it throws `SubagentError` with `code === "UNAUTHORIZED"` -> `no-owner`. That is its
   *   documented "no active runtime owner"; a settled activation keeps its registry handle
   *   (`agents.get` still answers) yet has no live tree, so the catalog proof stands;
   * - it throws anything else -> `fault`: an infrastructure failure, not a lifecycle fact,
   *   so the candidate is withheld with a reason instead of being read as "not live".
   *
   * Conflating these was a real defect. `AgentRegistry.get` keeps returning an object after
   * an activation settles (the detach closure belongs to whole-agent disposal, not to
   * activation teardown), so a resolver keyed on `get` calls `rootOf`, receives the
   * `UNAUTHORIZED` throw, and — treating it as a conflict — silently removed every settled
   * subagent from the candidate list.
   */
  readonly rootOf?: (agent: NativeAgentLike) => LiveRoot;
}

/** A resolved row, before the closed projection. */
type Row = { sessionId: string; rootSessionId: string; name?: string; activity?: "running" | "inactive"; depth?: number };

/** How a single candidate's root was decided. */
type Resolved =
  | { readonly kind: "ok"; readonly rootSessionId: string; readonly depth: number }
  | { readonly kind: "no-evidence" }
  | { readonly kind: "cycle" }
  | { readonly kind: "too-deep" }
  | { readonly kind: "conflict" };

/**
 * Resolve one candidate's delegation root by **proving** each upward step through the
 * parent's own catalog.
 *
 * The loop stops for one of two reasons, and the difference is the whole point:
 *
 * - the current Session has no `parentSession`, or its parent's catalog does **not** list
 *   it → it is not a delegation child, so it is its own root (this is the fork case);
 * - the parent cannot be observed, the chain revisits a Session, the step budget runs out,
 *   or the live `rootOf` disagrees → the identity cannot be stated, and the candidate is
 *   dropped rather than given a guess.
 *
 * `depth` is counted from the candidate outward on proven steps only, so it never claims a
 * nesting the catalog did not confirm.
 * @param candidateId - the Session whose root is wanted.
 * @param start - that Session's own view, already observed.
 * @param runtime - supplies the official live root when available.
 * @param signal - cancellation for this read.
 * @param budget - remaining upward steps; exhaustion means the data is not trustworthy.
 */
async function proveRoot(
  candidateId: string,
  start: SessionView,
  runtime: GrantSubjectRuntime,
  signal: AbortSignal,
  budget = 32,
): Promise<Resolved> {
  let currentId = candidateId;
  let current = start;
  let depth = 0;
  const seen = new Set<string>([candidateId]);
  for (;;) {
    signal.throwIfAborted();
    const parentId = current.header.parentSession;
    // No parent recorded: this Session is top-level and is its own root. Nothing to prove.
    if (typeof parentId !== "string" || parentId === "") return { kind: "ok", rootSessionId: currentId, depth };
    if (seen.has(parentId)) return { kind: "cycle" };
    if (budget <= 0) return { kind: "too-deep" };
    if (runtime.observe === undefined) return { kind: "no-evidence" };
    let parent: SessionView | undefined;
    try { parent = await runtime.observe(parentId, signal); }
    catch { return { kind: "no-evidence" }; }
    // The parent must be readable to be an ancestor at all. An unreadable parent is not
    // evidence that this Session is a fork, so it is "no evidence", not "own root".
    if (parent === undefined) return { kind: "no-evidence" };
    // The proof: only a Session present in its parent's catalog as a **local** child is a
    // delegation child. A fork is absent here even though `parentSession` may name the
    // source, which is exactly why `parentSession` alone must never decide this.
    const edge = parent.children.find(child => child.id === currentId);
    if (edge === undefined) return { kind: "ok", rootSessionId: currentId, depth };
    // An `external` row proves the parent ran one execution **without** a local child
    // Session. It proves neither that this Session is that child (no local Session was ever
    // created) nor that it is top-level — its header still points at this parent. That is an
    // unprovable identity, so it is withheld rather than resolved to either answer. Treating
    // it as self-root would state a root nothing verified, and a persisted candidate has no
    // live `rootOf` to catch it.
    if (edge.mode === "external") return { kind: "no-evidence" };
    seen.add(parentId);
    currentId = parentId;
    current = parent;
    depth += 1;
    budget -= 1;
  }
}

/**
 * Ask the official accessor, mapping its throw into the tagged "unavailable" answer.
 *
 * `rootOf` throws `UNAUTHORIZED` both for "not the exact live caller" and for "agent has no
 * active runtime owner"; either way it did not answer with a root, so the honest result is
 * `unavailable` — the same bucket as an empty return. It must not be conflated with a
 * disagreement, which is only possible when an actual root came back.
 * @param runtime - supplies the accessor.
 * @param agent - the Agent whose live root is wanted.
 */
function rootOfOf(runtime: GrantSubjectRuntime, agent: NativeAgentLike): LiveRoot {
  try {
    const answer = runtime.rootOf?.(agent);
    if (answer === undefined) return { kind: "fault" };
    return answer;
  } catch (error) {
    // Classified by the thrown error's type and code — the accessor's own contract — never
    // by matching its message text.
    const shaped = error as { readonly code?: unknown; readonly name?: unknown } | null | undefined;
    return shaped?.code === "UNAUTHORIZED" ? { kind: "no-owner" } : { kind: "fault" };
  }
}

/**
 * Resolve the Sessions this owner may name, in a stable order.
 *
 * @param runtime - the native services, each optional.
 * @param signal - cancellation for this read.
 * @returns the candidates, plus a reason whenever the list is empty.
 */
export async function grantSubjectCandidates(
  runtime: GrantSubjectRuntime,
  signal: AbortSignal,
): Promise<{ readonly candidates: readonly GrantSubjectCandidate[]; readonly reason?: string }> {
  if (runtime.workspaces?.list === undefined || runtime.agents?.get === undefined) {
    return { candidates: [], reason: "this Host does not expose the native Session registry, so no grant subject can be listed" };
  }
  let workspaces: readonly { readonly id: string; readonly sessionIds?: readonly string[] }[];
  try { workspaces = runtime.workspaces.list(); }
  catch { return { candidates: [], reason: "the native Workspace registry could not be read, so no grant subject can be listed" }; }

  // The visible set: Sessions this Host accounts for in a Workspace. Duplicates collapse,
  // because one Session cannot be two subjects. An ancestor observed during the walk is
  // never added here — listing must not widen what the owner can see.
  const visible: string[] = [];
  const seen = new Set<string>();
  for (const workspace of workspaces) {
    for (const sessionId of workspace.sessionIds ?? []) {
      if (typeof sessionId !== "string" || sessionId === "" || seen.has(sessionId)) continue;
      seen.add(sessionId);
      visible.push(sessionId);
    }
  }
  if (visible.length === 0) {
    return { candidates: [], reason: "no native Session is registered in a Workspace on this Host yet; start or select a Session, then reopen this form" };
  }
  if (runtime.observe === undefined) {
    return { candidates: [], reason: "this Host cannot read Session records, so no grant subject's delegation root can be verified" };
  }

  const rows: Row[] = [];
  let unreachable = 0;
  let unprovable = 0;
  let faulty = 0;
  for (const sessionId of visible) {
    if (signal.aborted) break;
    const agent = runtime.agents.get(sessionId);
    // The catalog has to come from the Session record in both cases, because a live Agent
    // does not expose its children's catalogue directly.
    let view: SessionView | undefined;
    try { view = await runtime.observe(sessionId, signal); }
    catch { view = undefined; }
    if (view === undefined) { unreachable += 1; continue; }
    const resolved = await proveRoot(sessionId, view, runtime, signal);
    if (resolved.kind !== "ok") { unprovable += 1; continue; }
    // The live cross-check, keyed on what the official accessor can actually say — not on
    // `agents.get`, which keeps answering for a settled handle, and not on `activity`/`status`,
    // which describe the Session store and the current turn rather than residency.
    let isLive = false;
    if (agent !== undefined && runtime.rootOf !== undefined) {
      const live = rootOfOf(runtime, agent);
      if (live.kind === "root") {
        // A real reference answer exists, so a disagreement is a conflict and is dropped.
        if (live.rootSessionId !== resolved.rootSessionId) { unprovable += 1; continue; }
        isLive = true;
      } else if (live.kind === "fault") {
        // Not a lifecycle fact: withhold rather than claim the Session is merely settled.
        faulty += 1;
        continue;
      }
      // `no-owner` stays here: a settled Session, so the catalog proof stands and the
      // candidate survives as non-live.
    }
    const title = agent?.session?.title ?? agent?.session?.name ?? view.header.title;
    const name = typeof title === "string" && title.trim() !== "" ? title : undefined;
    rows.push({
      sessionId, rootSessionId: resolved.rootSessionId,
      ...(name === undefined ? {} : { name }),
      // Activity is a live fact. A persisted Session is not "inactive"; it is simply not
      // loaded, which is a different statement, so the field stays absent.
      // Activity is claimed only for a Session with an active runtime owner. A stale
      // registry handle still carries an `idle` status, and reporting that as `inactive`
      // would state a live fact about a Session that is not loaded.
      // Activity is reported only when the official accessor confirmed a live tree, so a
      // settled Session never claims `inactive` (it is not loaded, which is different).
      ...(isLive && agent?.status === "running" ? { activity: "running" as const }
        : isLive && agent?.status === "idle" ? { activity: "inactive" as const } : {}),
      depth: resolved.depth,
    });
  }
  if (rows.length === 0) {
    if (faulty > 0) return { candidates: [], reason: "the Host could not resolve live delegation state for some Sessions, so none can be named as a grant subject right now" };
    return { candidates: [], reason: unprovable > 0
      ? "no Session registered in this Host's Workspaces has a catalog-proven delegation root, so none can be named as a grant subject"
      : "the Sessions registered in this Host's Workspaces could not be read, so none can be named as a grant subject" };
  }
  return { candidates: grantSubjectView(rows) };
}
