/**
 * Audit — one object's committed history, newest first.
 *
 * This segment is object-bound on purpose: the archive's `history` query takes an object (or
 * an invocation) and returns the chain of committed revisions that touched it, so a page that
 * listed artifacts and called itself "history" would be showing a different fact.
 *
 * The object is chosen from what the archive already holds: a filter input plus a native
 * `<select>` over the current artifact page, with the invocation list as the fallback for a
 * project whose work has no artifacts yet. The picker is therefore never a typed id, and
 * never empty for a reason the pane could fix.
 *
 * Each row is one commit: revision, action, sequence, changed count — and, behind a
 * disclosure, the full commit id, the operation id and the exact `object_id@revision`
 * references it changed. Nothing is inferred: a field the archive did not send is not shown.
 *
 * @module adapters/dsh/client/pages/audit
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { SegmentViewProps } from "../workspace.tsx";
import type { Fields, Query } from "../protocol.ts";
import { text } from "../protocol.ts";
import { Button, Disclosure, EmptyState, Mono, Select, Sheet, Skeleton, Table, type TableColumn, type TableRowData } from "../ui/primitives.tsx";
import {
  changedCount, changedRefs, ensurePagesStyle, flatRecord, idOf, orderHistory, shortId,
  useMore, useNarrowPane, usePageCache, useReadQueue, type CachedPage,
} from "./table.ts";

/** The object catalogue the picker offers: artifacts first, what history is usually asked of. */
const OBJECTS_QUERY: Query = { kind: "list", object_kind: "artifact" };

/** The fallback catalogue, for a project whose work has no artifacts yet. */
const FALLBACK_QUERY: Query = { kind: "list", object_kind: "invocation" };

/** One pickable object, as the picker needs it. */
interface Candidate {
  readonly id: string;
  readonly label: string;
  readonly kind: string;
}

/** Gather the picker's candidates from both catalogues, artifacts first, deduplicated by id. */
function candidates(artifacts: CachedPage | undefined, invocations: CachedPage | undefined): readonly Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const page of [artifacts, invocations]) {
    for (const raw of page?.items ?? []) {
      const item = flatRecord(raw);
      const id = idOf(item);
      if (id === undefined || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, kind: text(item.kind) ?? "object", label: text(item.title) ?? id });
    }
  }
  return out;
}

/** One row of the chain, as the four stated facts plus the disclosure's fields. */
interface ChainRow {
  readonly revision: string | undefined;
  readonly action: string;
  readonly sequence: number | undefined;
  readonly changed: number;
  readonly refs: readonly string[];
  readonly operation: string | undefined;
}

/**
 * Read one committed entry into the facts the chain states.
 * @param entry - one history entry (its fields are top-level, not under `body`).
 * @returns the row.
 */
function rowOf(entry: Fields): ChainRow {
  const sequence = entry.sequence;
  return {
    revision: text(entry.committed_revision) ?? text(entry.revision),
    action: text(entry.action) ?? text(entry.kind) ?? "—",
    sequence: typeof sequence === "number" && Number.isSafeInteger(sequence) ? sequence : undefined,
    changed: changedCount(entry),
    refs: changedRefs(entry),
    operation: text(entry.operation_id),
  };
}

/**
 * The audit segment.
 * @param props - the shell's segment view contract.
 * @returns the chain and the object picker, in the two body cells.
 */
export function AuditView({ t, state, controller, projectId, openSegment }: SegmentViewProps): ReactNode {
  useEffect(() => { ensurePagesStyle(); }, []);
  const narrow = useNarrowPane();
  const cache = usePageCache(state, projectId);
  const [objectId, setObjectId] = useState<string | undefined>(undefined);
  const [filter, setFilter] = useState<string>("");
  const [sheetOpen, setSheetOpen] = useState(false);

  const artifactPage = cache.get(OBJECTS_QUERY);
  const invocationPage = cache.get(FALLBACK_QUERY);
  const all = useMemo(() => candidates(artifactPage, invocationPage), [artifactPage, invocationPage]);
  const needle = filter.trim().toLowerCase();
  const matching = needle === "" ? all : all.filter(item => `${item.label} ${item.id}`.toLowerCase().includes(needle));
  const active = (objectId === undefined ? undefined : all.find(item => item.id === objectId)) ?? all[0];

  const historyQuery = useMemo<Query | undefined>(() => active === undefined ? undefined : { kind: "history", object_id: active.id }, [active]);
  const historyPage = cache.get(historyQuery);
  const chain = useMemo(() => orderHistory(historyPage?.items ?? []).map(rowOf), [historyPage]);

  const ready = state.connected && projectId !== "" && state.selected?.project_id === projectId;
  const read = useCallback((query: Query, next?: boolean) => { void controller.read(query, next ?? false); }, [controller]);
  const queue = useMemo(() => (historyQuery === undefined ? [OBJECTS_QUERY, FALLBACK_QUERY] : [OBJECTS_QUERY, FALLBACK_QUERY, historyQuery]), [historyQuery]);
  useReadQueue(read, ready, queue, query => cache.get(query) !== undefined, projectId);
  const more = useMore(read, historyQuery ?? OBJECTS_QUERY, state, historyPage);

  const loading = historyQuery !== undefined && historyPage === undefined;

  /**
   * Two columns, not four.
   *
   * The chain lives in a 300px master. Four columns (revision, action, sequence, changed)
   * left the action cell about 40px: the action name broke mid-word and the detail
   * disclosure's summary wrapped to one glyph per line (measured at 900px before this). The
   * revision keeps its own column because it is the chaining fact; sequence and changed count
   * are that commit's metadata, so they state themselves on the action cell's second line.
   * The disclosure then gets the whole cell width.
   */
  const columns: readonly TableColumn[] = [
    { key: "revision", header: t("auditRevision"), width: "92px", align: "start" },
    { key: "action", header: t("action") },
  ];
  const rows: readonly TableRowData[] = chain.map((row, index) => ({
    id: row.revision ?? `chain-${index}`,
    cells: {
      revision: <span className="ens-page-mono" title={row.revision ?? ""}>{row.revision === undefined ? "—" : shortId(row.revision)}</span>,
      action: (
        <span className="ens-page-stack" style={{ gap: "var(--ens-space-2)" }}>
          <span className="ens-page-prose">{row.action}</span>
          <span className="ens-page-ev-meta">
            {row.sequence !== undefined ? <span>{t("sequence")} {row.sequence}</span> : null}
            <span>{row.changed} {t("changedObjects")}</span>
          </span>
          <Disclosure summary={t("auditDetail")}>
            <dl className="ens-dl">
              <dt>{t("auditCommit")}</dt>
              <dd>{row.revision === undefined ? <span className="ens-page-muted">—</span> : <Mono value={row.revision} label={t("auditCommit")} copiedLabel={t("saved")} wrap />}</dd>
              {row.operation !== undefined ? (
                <>
                  <dt>{t("operationId")}</dt>
                  <dd><span className="ens-page-mono ens-page-mono--wrap">{row.operation}</span></dd>
                </>
              ) : null}
              <dt>{t("changedObjects")}</dt>
              <dd>{row.refs.length === 0 ? <span className="ens-page-muted">—</span> : (
                <ul className="ens-page-prose" style={{ margin: 0, paddingInlineStart: "1.1em" }}>
                  {row.refs.map(ref => <li key={ref}><span className="ens-page-mono ens-page-mono--wrap">{ref}</span></li>)}
                </ul>
              )}</dd>
            </dl>
          </Disclosure>
        </span>
      ),
    },
  }));

  const masterContents = (
    <>
      <div className="ens-page-head">
        <span>{t("auditHistory")}</span>
        <span className="ens-page-head-gap" />
        <span>{chain.length} {t("workCount")}</span>
      </div>
      <div className="ens-page-scroll">
        {loading ? (
          <div style={{ padding: "12px" }}><Skeleton rows={5} label={t("statePending")} /></div>
        ) : active === undefined ? (
          <EmptyState title={t("auditNoObjectsTitle")}>{t("auditNoObjectsBody")}</EmptyState>
        ) : chain.length === 0 ? (
          <EmptyState title={t("auditEmptyTitle")}>{t("auditEmptyBody")}</EmptyState>
        ) : (
          <Table columns={columns} rows={rows} ariaLabel={`${t("auditHistory")} — ${active === undefined ? "" : active.label}`} />
        )}
      </div>
      <div className="ens-page-foot">
        <span>{active === undefined ? "" : shortId(active.id)}</span>
        <span className="ens-page-row" style={{ gap: "var(--ens-space-3)" }}>
          <Button variant="ghost" size="sm" onClick={() => { setSheetOpen(true); }}>{t("auditObjectDetails")}</Button>
          {more.available ? <Button variant="secondary" size="sm" busy={more.busy} onClick={more.more}>{t("continueAction")}</Button> : null}
        </span>
      </div>
    </>
  );

  const inspector = (
    <div className="ens-page-inspector">
      <div className="ens-page-pad">
        <div className="ens-page-stack">
          <h2 className="ens-page-title">{t("auditTitle")}</h2>
          <p className="ens-page-muted">{t("auditIntro")}</p>
        </div>
        <div className="ens-page-picker" style={{ border: "1px solid var(--ens-border)", borderRadius: "var(--ens-radius-2)" }}>
          <label className="ens-page-label" htmlFor="ens-audit-filter">{t("auditPickObject")}</label>
          <input
            id="ens-audit-filter"
            className="ens-input"
            type="search"
            value={filter}
            placeholder={t("filter")}
            onChange={event => { setFilter(event.target.value); }}
          />
          <Select
            aria-label={t("auditPickObject")}
            value={active?.id ?? ""}
            disabled={matching.length === 0}
            onChange={event => { setObjectId(event.target.value === "" ? undefined : event.target.value); }}
          >
            {matching.length === 0 ? <option value="">{t("auditNoMatch")}</option> : null}
            {matching.map(item => <option key={item.id} value={item.id}>{item.kind} · {item.label}</option>)}
          </Select>
        </div>
        <dl className="ens-dl">
          <dt>{t("identifier")}</dt>
          <dd>{active === undefined ? <span className="ens-page-muted">—</span> : <span className="ens-page-mono ens-page-mono--wrap">{active.id}</span>}</dd>
          <dt>{t("kind")}</dt>
          <dd>{active?.kind ?? <span className="ens-page-muted">—</span>}</dd>
          <dt>{t("auditChainLength")}</dt>
          <dd>{chain.length}</dd>
        </dl>
        <div className="ens-page-row" style={{ justifyContent: "space-between" }}>
          <Button variant="ghost" size="sm" onClick={() => { openSegment("work"); }}>{t("auditBackToWork")}</Button>
          <span className="ens-page-mono">{state.page === undefined ? "" : shortId(state.page.read_revision)}</span>
        </div>
      </div>
    </div>
  );

  if (narrow) {
    return (
      <div className="ens-page-master">
        {masterContents}
        <Sheet open={sheetOpen} onClose={() => { setSheetOpen(false); }} title={t("auditTitle")}>
          {inspector}
        </Sheet>
      </div>
    );
  }
  return (
    <>
      <div className="ens-page-master">{masterContents}</div>
      {inspector}
    </>
  );
}
