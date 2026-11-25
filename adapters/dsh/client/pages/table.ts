/**
 * Shared page logic: record shaping, orderings, the per-view read cache, and page geometry.
 *
 * Every page view in this tab needs the same things, and none of them belongs to one view:
 *
 * 1. **A record as a person reads it.** Wire records carry their fields under `body`
 *    (`{id, kind, object_revision, body: {title, goal, …}}`), and a lesson search wraps the
 *    record under `lesson`. Doing the flattening once here keeps four views from each
 *    inventing a slightly different rule.
 * 2. **Orderings that mean something.** The work list is grouped active → paused → rest and
 *    must stay stable inside a group (a list that reshuffles on every read is unusable); the
 *    audit chain is newest-first by commit sequence.
 * 3. **A read cache per view.** The controller publishes exactly one `page`, and every view
 *    here needs a master list *and* a detail read at the same time. `usePageCache` keeps the
 *    pages this pane has seen, keyed by project + query, so a detail read cannot blank the
 *    list it was opened from. It stores only pages the controller actually published — it
 *    never invents a record.
 * 4. **Page geometry.** 300px master / fluid inspector is the shell's grid; row heights, the
 *    inner scroller that lets the table header stick, the timeline ledger and the container
 *    query that drops a column in a narrow master are page-level. One stylesheet, installed
 *    once per document by a marker attribute — the same shape as `panel/style.ts`, for the
 *    same reason (a `.css` import makes the packer emit a second output).
 *
 * No React component lives here; the views own their markup. The functions below the hooks
 * are pure, and `table.test.ts` checks them.
 *
 * @module adapters/dsh/client/pages/table
 */
import { useEffect, useState } from "react";
import type { Snapshot } from "../controller.ts";
import type { PillTone } from "../ui/primitives.tsx";
import { record, text, type Fields, type Json, type Page, type Query } from "../protocol.ts";
import { ensureEnsembleStyle } from "../panel/style.ts";

/* ============================================================
   Query identity
   ============================================================ */

/**
 * A stable key for one read query.
 *
 * `cursor` is dropped on purpose: a continuation is the *same* read (the controller reuses
 * the base query and appends to the page), so a cursor must not create a second cache slot.
 * Everything else is identity — two lesson searches are two different pages although they
 * share a kind.
 * @param query - the query, or undefined.
 * @returns a JSON key; the empty string for undefined.
 */
export function queryKey(query: Query | undefined): string {
  if (query === undefined) return "";
  const { cursor: _cursor, ...rest } = query as Query & { readonly cursor?: string };
  const sorted: Record<string, Json> = {};
  for (const name of Object.keys(rest).sort()) sorted[name] = (rest as Record<string, Json>)[name]!;
  return JSON.stringify(sorted);
}

/**
 * The cache key of one page: the project it was read for, then the query.
 *
 * The project is part of the key because the wire query does not carry one (the controller
 * adds `project_id` when it sends). Switching projects must therefore not find the previous
 * project's page under the same shape.
 * @param scope - the selected project id.
 * @param query - the query.
 * @returns the cache key.
 */
export function pageKey(scope: string, query: Query | undefined): string {
  return `${scope}\u0000${queryKey(query)}`;
}

/* ============================================================
   Record shaping (pure)
   ============================================================ */

/**
 * One wire record with its body fields lifted to the top level.
 *
 * Three layers, and the order is the whole point:
 *
 * 1. **Body** — the record's own prose (`title`, `goal`, `trigger`, …).
 * 2. **Match wrapper** — a lesson search result is `{lesson, status, applicability, reasons,
 *    snippet}`; the derived status and applicability live on the *wrapper*, not inside the
 *    lesson, and dropping them would leave every lesson looking equal.
 * 3. **Record envelope** — `id`, `kind`, `object_revision`, which must never be shadowed by a
 *    body field of the same name.
 *
 * Records with no body and no wrapper come back unchanged.
 * @param item - one page item.
 * @returns the flattened record.
 */
export function flatRecord(item: Fields): Fields {
  const wrapped = record(item.lesson);
  const inner = wrapped ? (item.lesson as Fields) : item;
  const body = record(inner.body) ? (inner.body as Fields) : undefined;
  const extras = wrapped ? Object.fromEntries(Object.entries(item).filter(([key]) => key !== "lesson")) : undefined;
  return { ...(body ?? {}), ...(extras ?? {}), ...inner };
}

/** The record's identity: `id` first, then the two aliases older payloads used. */
export function idOf(item: Fields): string | undefined {
  return text(item.id) ?? text(item.object_id) ?? text(item.invocation_id);
}

/**
 * A human title, never invented.
 *
 * The stored title first, then the few prose fields a kind actually uses, then the id. A
 * record with none of them shows its id rather than a fabricated name.
 */
export function titleOf(item: Fields): string | undefined {
  return text(item.title) ?? text(item.summary) ?? text(item.statement) ?? text(item.method)
    ?? text(item.question) ?? text(item.trigger) ?? text(item.overview) ?? idOf(item);
}

/** The object revision as a number, or undefined when the payload carries none. */
export function revisionOf(item: Fields): number | undefined {
  const value = item.object_revision;
  return typeof value === "number" && Number.isSafeInteger(value) ? value : undefined;
}

/** The creation sequence that orders a timeline; a number that sorts last when absent. */
export function sequenceOf(item: Fields): number {
  const value = item.created_sequence;
  return typeof value === "number" && Number.isSafeInteger(value) ? value : Number.MAX_SAFE_INTEGER;
}

/**
 * Who wrote a record, as a short stable label.
 *
 * Session ids are opaque, so the label is the kind plus the first eight characters: enough to
 * tell two authors apart, never a fabricated display name (the archive stores none).
 * @param author - the `author` field.
 * @returns the label, or undefined when the field is absent or not an actor.
 */
export function actorLabel(author: Json | undefined): string | undefined {
  if (!record(author)) return undefined;
  const kind = text(author.kind);
  if (kind === "owner") {
    const id = text(author.ownerId);
    return id === undefined ? "owner" : `owner · ${id.slice(0, 8)}`;
  }
  if (kind === "session") {
    const id = text(author.sessionId);
    return id === undefined ? "session" : `session · ${id.slice(0, 8)}`;
  }
  return undefined;
}

/**
 * A middle-shortened identity, for a 300px column.
 *
 * Short ids show whole; long ones keep both ends, because the prefix is how the archive names
 * an object and the suffix distinguishes two commits from the same run.
 */
export function shortId(id: string): string {
  return id.length <= 18 ? id : `${id.slice(0, 10)}…${id.slice(-4)}`;
}

/** Collapse whitespace and cut on a word boundary; returns text only, never markup. */
export function excerpt(value: string | undefined, max: number): string | undefined {
  if (value === undefined) return undefined;
  const flat = value.replace(/\s+/gu, " ").trim();
  if (flat === "") return undefined;
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Bytes as a person reads them (SI units, one decimal above 1 KB). */
export function byteCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value < 1000) return `${Math.round(value)} B`;
  if (value < 1_000_000) return `${(value / 1000).toFixed(1)} KB`;
  return `${(value / 1_000_000).toFixed(1)} MB`;
}

/** `id@revision`, the form the audit drilldown names an object in. */
export function refLabel(item: Fields): string | undefined {
  const id = idOf(item);
  if (id === undefined) return undefined;
  const revision = revisionOf(item);
  return revision === undefined ? id : `${id}@${revision}`;
}

/* ============================================================
   Orderings (pure)
   ============================================================ */

/**
 * The work list's group rank: active first, then paused/blocked, then the rest.
 *
 * `paused` is not a lifecycle the archive writes today (the vocabulary is
 * active|blocked|completed|abandoned), but a payload may carry it and the design asked for
 * that second group, so it is named rather than folded into "the rest".
 */
export function invocationRank(value: string | undefined): number {
  if (value === "active") return 0;
  if (value === "paused" || value === "blocked") return 1;
  return 2;
}

/**
 * Group invocations without disturbing the archive's order inside a group.
 *
 * The original index is the tie-breaker rather than relying on engine stability: this list is
 * the primary surface, and a reordering of equals would move rows under the pointer.
 * @param items - flattened invocation records.
 * @returns the ordered records.
 */
export function orderInvocations(items: readonly Fields[]): readonly Fields[] {
  return items
    .map((item, index) => ({ item, index, rank: invocationRank(text(item.lifecycle) ?? text(item.status)) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(entry => entry.item);
}

/**
 * The committed history chain, newest first.
 *
 * Ordered by the archived `sequence`, not by arrival: a page assembled from a continuation
 * can arrive out of order. Entries without a numeric sequence keep their page order and sink
 * below the ordered ones, so "newest first" is never claimed for a value that is absent.
 * @param items - history entries (raw: their fields are top-level, not under `body`).
 * @returns the chain.
 */
export function orderHistory(items: readonly Fields[]): readonly Fields[] {
  return items
    .map((item, index) => {
      const value = item.sequence;
      return { item, index, seq: typeof value === "number" && Number.isSafeInteger(value) ? value : undefined };
    })
    .sort((a, b) => {
      if (a.seq === undefined && b.seq === undefined) return a.index - b.index;
      if (a.seq === undefined) return 1;
      if (b.seq === undefined) return -1;
      return b.seq - a.seq || a.index - b.index;
    })
    .map(entry => entry.item);
}

/** How many objects one history entry changed. */
export function changedCount(entry: Fields): number {
  return Array.isArray(entry.changed) ? entry.changed.length : 0;
}

/** The object references a history entry changed, as `id@revision` strings. */
export function changedRefs(entry: Fields): readonly string[] {
  if (!Array.isArray(entry.changed)) return [];
  const out: string[] = [];
  for (const value of entry.changed) {
    if (!record(value)) continue;
    const id = text(value.object_id);
    if (id === undefined) continue;
    const revision = value.object_revision;
    out.push(typeof revision === "number" ? `${id}@${revision}` : id);
  }
  return out;
}

/* ============================================================
   Status tone (pure)
   ============================================================ */

const OK = new Set(["accepted", "passed", "active", "current", "supported", "returned", "committed", "complete", "matched", "applied"]);
const WARN = new Set(["partial", "proposed", "revise", "unknown", "deferred", "planned", "draft", "pending", "not_run", "unavailable"]);
const DANGER = new Set(["rejected", "failed", "contested", "blocked", "abandoned", "mismatch", "retired", "withdrawn"]);

/**
 * A pill tone for one archive state word.
 *
 * Central so the same word never reads green in one column and red in another. Unknown words
 * get `neutral`, which is a bordered pill with a dot and text — never colour alone.
 */
export function stateTone(value: string | undefined): PillTone {
  if (value === undefined) return "neutral";
  const word = value.toLowerCase();
  if (OK.has(word)) return "ok";
  if (WARN.has(word)) return "warn";
  if (DANGER.has(word)) return "danger";
  return "neutral";
}

/* ============================================================
   The per-view read cache
   ============================================================ */

/** One page this pane read, as the controller published it. */
export interface CachedPage {
  readonly items: readonly Fields[];
  readonly read_revision: string;
  readonly completeness: Page["completeness"];
  readonly reason?: string;
  readonly next_cursor?: string;
}

/** How many distinct pages one pane may keep. Bounded so a filter cannot grow the cache. */
const CACHE_LIMIT = 12;

/** What a view reads pages through. */
export interface PageCache {
  /** The page for this query in this view's project, or undefined when it has not arrived. */
  readonly get: (query: Query | undefined) => CachedPage | undefined;
  /** The project whose pages this cache holds. */
  readonly scope: string;
}

function toCached(page: Page): CachedPage {
  return {
    items: page.items,
    read_revision: page.read_revision,
    completeness: page.completeness,
    ...(page.reason !== undefined ? { reason: page.reason } : {}),
    ...(page.next_cursor !== undefined ? { next_cursor: page.next_cursor } : {}),
  };
}

/**
 * Keep the pages this pane has read, keyed by project + query.
 *
 * Why not read `state.page` directly: the controller holds exactly one page and every view
 * here needs at least two (a list and a detail). Reading history for the selected object
 * replaces the object list, and a view built on `state.page` would blank its own master
 * column mid-interaction.
 *
 * The live page is also merged at render time, so the first paint after a read is the page
 * itself rather than one skeleton frame. Capture is guarded on the project the read belongs
 * to: a page read for another project is not this project's page.
 *
 * @param state - the controller snapshot the shell rendered from.
 * @param scope - the project this view is showing (`""` on the bootstrap path).
 * @returns a lookup over the cached pages.
 */
export function usePageCache(state: Snapshot, scope: string): PageCache {
  const [cache, setCache] = useState<Readonly<Record<string, CachedPage>>>({});
  const page = state.page;
  const query = state.query;
  const belongs = scope !== "" && state.selected?.project_id === scope;
  useEffect(() => {
    if (page === undefined || query === undefined || !belongs) return;
    const key = pageKey(scope, query);
    setCache(current => {
      const previous = current[key];
      if (previous !== undefined
        && previous.read_revision === page.read_revision
        && previous.items === page.items
        && previous.next_cursor === page.next_cursor
        && previous.completeness === page.completeness) return current;
      const next: Record<string, CachedPage> = { ...current };
      next[key] = toCached(page);
      const keys = Object.keys(next);
      if (keys.length > CACHE_LIMIT) for (const stale of keys.slice(0, keys.length - CACHE_LIMIT)) delete next[stale];
      return next;
    });
  }, [page, query, scope, belongs]);
  const liveKey = belongs && query !== undefined ? pageKey(scope, query) : "";
  return {
    scope,
    get: (target: Query | undefined): CachedPage | undefined => {
      if (target === undefined) return undefined;
      const key = pageKey(scope, target);
      const cached = cache[key];
      if (cached !== undefined) return cached;
      return liveKey === key && page !== undefined ? toCached(page) : undefined;
    },
  };
}

/**
 * Ask for one query, once, until its page is in the cache.
 *
 * `cached` is what stops the loop. A refused read does not re-fire: the dependencies only
 * change when the query identity, readiness or cache changes, and retry is the shell's
 * banner and its own re-read — a view that retried by itself would spin against a denial.
 *
 * @param read - the controller's read action.
 * @param ready - a project is selected and the connection is up.
 * @param query - the query to read, or undefined when the view is not asking yet.
 * @param cached - whether this query's page is already held.
 */
export function useEnsureRead(
  read: (query: Query) => void,
  ready: boolean,
  query: Query | undefined,
  cached: boolean,
): void {
  const key = queryKey(query);
  useEffect(() => {
    if (!ready || query === undefined || cached) return;
    read(query);
    // `read` and `query` are left out deliberately: both are new objects every render, and
    // the key, readiness and cache state are the real preconditions.
  }, [key, ready, cached]);
}

/**
 * Drive a short queue of reads, one at a time.
 *
 * The controller accepts one page at a time and drops the responses of superseded requests,
 * so issuing three reads in one tick would settle exactly one of them. This hook asks for the
 * first query that is neither cached nor already attempted for this selection; when its page
 * lands, the next one goes. The attempt set is keyed by the caller's signature, so a new
 * selection starts a new round and a refused read is not retried by the view.
 *
 * @param read - the controller's read action.
 * @param ready - a project is selected and the connection is up.
 * @param queries - queries in priority order; the cache is consulted through `cached`.
 * @param cached - whether one query's page is already held.
 * @param signature - identity of the round (the selection), resetting the attempt set.
 */
export function useReadQueue(
  read: (query: Query) => void,
  ready: boolean,
  queries: readonly Query[],
  cached: (query: Query) => boolean,
  signature: string,
): void {
  const [round, setRound] = useState<{ readonly signature: string; readonly keys: readonly string[] }>({ signature, keys: [] });
  const pending = queries.find((query) => !cached(query) && !(round.signature === signature && round.keys.includes(queryKey(query))));
  const pendingKey = pending === undefined ? "" : queryKey(pending);
  useEffect(() => {
    if (!ready || pending === undefined) return;
    const key = queryKey(pending);
    setRound(current => current.signature === signature
      ? (current.keys.includes(key) ? current : { signature, keys: [...current.keys, key] })
      : { signature, keys: [key] });
    read(pending);
  }, [signature, ready, pendingKey]);
}

/** What a list footer's continuation control needs. */
export interface MoreState {
  /** Whether the archive says more records exist for this exact query. */
  readonly available: boolean;
  /** A continuation is in flight. */
  readonly busy: boolean;
  /** Ask for the next page of the same query. */
  readonly more: () => void;
}

/**
 * The page-local `Continue` affordance.
 *
 * The shell already owns the *banner* for a partial page, and that banner's action continues
 * whatever the controller currently holds. This is the list's own footer control: it is
 * available only when the page in *this* column is the one with a cursor, so a footer button
 * can never continue a different column's query.
 *
 * Busy is read from the controller rather than held locally: a second click while the first
 * read is in flight is the duplicate-continuation defect, and the controller is the only
 * authority on whether a read is pending.
 * @param read - the controller's read action (`next = true` continues).
 * @param query - the query this column owns.
 * @param state - the controller snapshot.
 * @param page - the page in this column.
 * @returns the footer's state and handler.
 */
export function useMore(
  read: (query: Query, next?: boolean) => void,
  query: Query,
  state: Snapshot,
  page: CachedPage | undefined,
): MoreState {
  const owns = state.query !== undefined && queryKey(state.query) === queryKey(query);
  const available = page?.next_cursor !== undefined && page.completeness === "partial";
  return {
    available,
    busy: owns && state.loading,
    more: () => { if (available && !(owns && state.loading)) read(query, true); },
  };
}

/**
 * Whether the pane is in its single-column mode (the shell's own 820px split boundary).
 *
 * The inspector then becomes a sheet over the list instead of a second column, which is what
 * keeps 390px from clipping the pane body.
 * @returns true below 820px.
 */
export function useNarrowPane(): boolean {
  const media = "(max-width: 819px)";
  const [narrow, setNarrow] = useState<boolean>(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(media).matches);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(media);
    const update = (): void => { setNarrow(query.matches); };
    update();
    query.addEventListener("change", update);
    return () => { query.removeEventListener("change", update); };
  }, []);
  return narrow;
}

/* ============================================================
   Page stylesheet

   There is deliberately NO stylesheet here. Every class these four views use
   (`ens-page-*`, `ens-dl`, `ens-input`, `ens-textarea`, `ensemble-safe-*`) is defined in
   `ui/tokens.ts` — the one component vocabulary — and the pane geometry beneath it in
   `panel/style.ts`. A third stylesheet owned by the pages is exactly how the previous
   render layer rotted into undefined classes, so the pages contribute none.

   `ensurePagesStyle` stays as the views' single call site, and now only proves the shared
   sheet is installed: a view must be renderable on its own (a test, a harness) without the
   shell having mounted first.
   ============================================================ */

/**
 * Make sure the shared stylesheets are in the document.
 *
 * Delegates to `panel/style.ts`, which installs `ENSEMBLE_CSS` (every component and page
 * class) plus `SHELL_CSS` (the pane geometry) once per document by marker attribute. The
 * pages own no sheet of their own; this exists so a view rendered outside the shell — a
 * static harness, a future isolated test — still gets the vocabulary its classes come from.
 */
export function ensurePagesStyle(): void {
  ensureEnsembleStyle();
}
