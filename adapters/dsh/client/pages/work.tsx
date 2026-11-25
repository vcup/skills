/**
 * Work — the tab's primary surface: invocations as a ledger, one invocation's story beside it.
 *
 * The master column is a real `<table>`: a status pill, the stored title, the identity and
 * object revision in mono, and a goal excerpt. Rows are 36px, grouped active → paused → rest
 * and stable inside a group, and each row's title is a button so selection is keyboard-native
 * (Tab into the list, ↑/↓ to move, Enter to open). The header is sticky because the master
 * cell is its own scroller.
 *
 * The inspector is the selected invocation's story, in the order a reader needs it: the
 * checkpoint (goal, next action, candidate), then one timeline of attempts, contributions and
 * checks with their status, author, revision and limits, then the decision strip. Two write
 * affordances exist and neither pretends: `Review decision` and the decision form are gated on
 * `controller.canManage("decide")`, which is false for records — a decision is written by an
 * Ensemble model tool through the archive, and the copy says so instead of arming a control
 * that could only fail. `Switch invocation` returns to the list (at 390px it closes the sheet).
 *
 * Abnormal conditions are the shell's: this file renders no banner. A partial page shows the
 * records it has plus the page-local `Continue`, which the shared `useMore` hook drives
 * against the controller's own cursor.
 *
 * @module adapters/dsh/client/pages/work
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { SegmentViewProps } from "../workspace.tsx";
import type { Fields, Query } from "../protocol.ts";
import { record, text } from "../protocol.ts";
import { Badge, Button, EmptyState, Field, Mono, SegmentedControl, Sheet, Skeleton, StatusPill, Table, type TableColumn, type TableRowData } from "../ui/primitives.tsx";
import {
  actorLabel, ensurePagesStyle, excerpt, flatRecord, idOf, orderInvocations, sequenceOf, shortId, stateTone,
  useMore, useNarrowPane, usePageCache, useReadQueue, type CachedPage,
} from "./table.ts";

/** The master query: every invocation in this project. One module constant, so identity is stable. */
const LIST_QUERY: Query = { kind: "list", object_kind: "invocation" };

/** The decision vocabulary, in the archive's own words. */
const DISPOSITIONS = ["accepted", "rejected", "revise", "deferred"] as const;

/** A check record keeps its payload under `check`; older fixtures put it at the top level. */
function checkBody(item: Fields): Fields {
  return record(item.check) ? (item.check as Fields) : item;
}

/** One timeline entry: what kind of evidence it is, and how it is stated. */
interface Entry {
  readonly item: Fields;
  readonly kind: "attempt" | "contribution" | "check";
  readonly title: string;
  readonly state: string | undefined;
  readonly note: string | undefined;
}

/**
 * Assemble the timeline from the three kind lists.
 *
 * Every record is flattened first: the archive stores an attempt's question under
 * `body.question`, and reading the raw record silently rendered the tuple index instead of
 * the question (found by looking at `pages-preview/work-900.png`). Ordering follows the
 * archive's `created_sequence`, so a contribution never appears before the attempt it
 * belongs to; ties keep the archive's order within their kind.
 *
 * A record with no prose of its own is not given a fabricated title — the view states the
 * kind instead, which reads as "this evidence is a check with no recorded method", which is
 * the truth.
 * @param attempts - attempt records.
 * @param contributions - contribution records.
 * @param checks - check records.
 * @returns the ordered evidence entries.
 */
function timeline(attempts: readonly Fields[], contributions: readonly Fields[], checks: readonly Fields[]): readonly Entry[] {
  const entries: Entry[] = [];
  for (const raw of attempts) {
    const item = flatRecord(raw);
    entries.push({
      item, kind: "attempt",
      title: text(item.question) ?? text(item.expected_output) ?? "",
      state: text(item.progress),
      note: text(item.difference_or_redundancy),
    });
  }
  for (const raw of contributions) {
    const item = flatRecord(raw);
    entries.push({
      item, kind: "contribution",
      title: text(item.summary) ?? "",
      state: text(item.disposition) ?? text(item.state),
      note: text(item.limitations),
    });
  }
  for (const raw of checks) {
    const item = flatRecord(raw);
    const body = checkBody(item);
    entries.push({
      item, kind: "check",
      title: text(body.method) ?? text(body.action) ?? text(body.rationale) ?? "",
      state: text(body.result) ?? text(body.conclusion),
      note: text(body.limits) ?? text(body.scope),
    });
  }
  return entries
    .map((entry, index) => ({ entry, index, seq: sequenceOf(entry.item) }))
    .sort((a, b) => a.seq - b.seq || a.index - b.index)
    .map(row => row.entry);
}

/** The legacy kind code shown in the timeline gutter: A1, C, K. */
function kindCode(entry: Entry, index: number, entries: readonly Entry[]): string {
  if (entry.kind === "attempt") {
    return `A${entries.slice(0, index + 1).filter(other => other.kind === "attempt").length}`;
  }
  return entry.kind === "contribution" ? "C" : "K";
}

/**
 * Render one invocation's detail read set.
 *
 * Separated from the view so the loading, empty and error reading of the three lists is one
 * branch each, and the view keeps a single return shape at both widths.
 */
function Inspector({ t, selected, attempts, contributions, checks, detailReady, canDecide, decisionGate, onSwitch, onHistory }: {
  readonly t: SegmentViewProps["t"];
  readonly selected: Fields | undefined;
  readonly attempts: CachedPage | undefined;
  readonly contributions: CachedPage | undefined;
  readonly checks: CachedPage | undefined;
  readonly detailReady: boolean;
  readonly canDecide: boolean;
  readonly decisionGate: string;
  readonly onSwitch: () => void;
  readonly onHistory: () => void;
}): ReactNode {
  const [verdict, setVerdict] = useState<string>("accepted");
  const [statement, setStatement] = useState<string>("");

  if (selected === undefined) {
    return (
      <div className="ens-page-pad">
        <EmptyState title={t("workSelectTitle")}>{t("workSelectBody")}</EmptyState>
      </div>
    );
  }
  const id = idOf(selected);
  const entries = timeline(attempts?.items ?? [], contributions?.items ?? [], checks?.items ?? []);
  const lifecycle = text(selected.lifecycle) ?? text(selected.status);
  const goal = text(selected.goal);
  const next = record(selected.next) ? (selected.next as Fields) : undefined;
  const candidate = record(selected.candidate_ref) ? (selected.candidate_ref as Fields) : undefined;
  const loading = !detailReady && attempts === undefined && contributions === undefined && checks === undefined;

  return (
    <div className="ens-page-pad">
      <div className="ens-page-stack">
        <div className="ens-page-row" style={{ alignItems: "flex-start" }}>
          <h2 className="ens-page-title" style={{ flex: "1 1 240px" }}>{text(selected.title) ?? id ?? t("invocation")}</h2>
          {lifecycle !== undefined ? <StatusPill tone={stateTone(lifecycle)}>{lifecycle}</StatusPill> : null}
        </div>
        <div className="ens-page-row">
          {id !== undefined ? <Mono value={id} label={t("objectId")} copiedLabel={t("saved")} /> : null}
          <Button variant="ghost" size="sm" onClick={onSwitch}>{t("workSwitch")}</Button>
        </div>
      </div>

      <section className="ens-page-stack" aria-labelledby="ens-work-checkpoint">
        <h3 className="ens-page-section" id="ens-work-checkpoint">{t("workCheckpoint")}</h3>
        <dl className="ens-dl">
          <dt>{t("workGoal")}</dt>
          <dd>{goal ?? <span className="ens-page-muted">{t("workUnrecorded")}</span>}</dd>
          {next !== undefined ? (
            <>
              <dt>{t("workNextAction")}</dt>
              <dd>
                {text(next.action) ?? "—"}
                {text(next.intended_result) !== undefined ? <span className="ens-page-muted"> — {text(next.intended_result)}</span> : null}
              </dd>
            </>
          ) : null}
          {candidate !== undefined ? (
            <>
              <dt>{t("candidate")}</dt>
              <dd>
                <span className="ens-page-mono">{shortId(text(candidate.object_id) ?? "—")}@{String(candidate.object_revision ?? "—")}</span>
                {text(selected.description) !== undefined ? <span className="ens-page-muted"> — {text(selected.description)}</span> : null}
              </dd>
            </>
          ) : null}
        </dl>
      </section>

      <section className="ens-page-stack" aria-labelledby="ens-work-timeline">
        <h3 className="ens-page-section" id="ens-work-timeline">
          {t("workTimeline")}
          <span className="ens-page-note">
            {String((attempts?.items.length ?? 0))} {t("attempts")} · {String(contributions?.items.length ?? 0)} {t("contributions")} · {String(checks?.items.length ?? 0)} {t("checks")}
          </span>
        </h3>
        {loading ? <Skeleton rows={3} label={t("statePending")} /> : entries.length === 0 ? (
          <p className="ens-page-muted">{t("workNothingYet")}</p>
        ) : (
          <div className="ens-page-timeline">
            {entries.map((entry, index) => {
              const revision = typeof entry.item.object_revision === "number" ? entry.item.object_revision : undefined;
              const author = actorLabel(entry.item.author);
              const entryId = idOf(entry.item);
              return (
                <div key={`${entry.kind}:${entryId ?? index}`} className={entry.kind === "attempt" ? "ens-page-ev ens-page-ev--attempt" : "ens-page-ev"}>
                  <span className="ens-page-kind" aria-hidden="true">{kindCode(entry, index, entries)}</span>
                  <div>
                    <div className="ens-page-ev-title">{entry.title === "" ? t(entry.kind === "attempt" ? "attempts" : entry.kind === "check" ? "checks" : "contributions") : entry.title}</div>
                    <div className="ens-page-ev-meta">
                      {entryId !== undefined ? <span className="ens-page-mono">{shortId(entryId)}</span> : null}
                      {revision !== undefined ? <span>{t("revision")} {String(revision)}</span> : null}
                      {author !== undefined ? <span>{t("workAuthor")} {author}</span> : null}
                    </div>
                    <div className="ens-page-ev-note">
                      {entry.state !== undefined ? <Badge tone={stateTone(entry.state)}>{entry.state}</Badge> : null}
                      {entry.note !== undefined && entry.note !== "" ? <span>{entry.note}</span> : null}
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="ens-page-decision">
              <div className="ens-page-decision-actions">
                <span className="ens-page-label">{t("workDecisionPending")}</span>
                <Button variant="primary" size="sm" disabled={!canDecide} disabledReason={decisionGate}>{t("workReviewDecision")}</Button>
              </div>
              <div className="ens-page-stack">
                <span className="ens-page-label">{t("workDecisionTitle")}</span>
                <SegmentedControl
                  label={t("workDisposition")}
                  name="ensemble-decision-verdict"
                  items={DISPOSITIONS.map(item => ({ id: item, label: t(item === "accepted" ? "workVerdictAccepted" : item === "rejected" ? "workVerdictRejected" : item === "revise" ? "workVerdictRevise" : "workVerdictDeferred"), disabled: !canDecide }))}
                  value={verdict}
                  onChange={value => { if (canDecide) setVerdict(value); }}
                />
                <Field label={t("workStatement")} help={canDecide ? t("workStatementHint") : undefined}>
                  {aria => (
                    <textarea
                      {...aria}
                      className="ens-textarea"
                      value={statement}
                      disabled={!canDecide}
                      onChange={event => { setStatement(event.target.value); }}
                    />
                  )}
                </Field>
                {canDecide ? null : <p className="ens-page-muted">{decisionGate}</p>}
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="ens-page-row" style={{ justifyContent: "space-between" }}>
        <span className="ens-page-muted">{t("workRecordsFoot")}</span>
        <Button variant="ghost" size="sm" onClick={onHistory}>{t("workHistoryLink")}</Button>
      </div>
    </div>
  );
}

/**
 * The work segment.
 *
 * Reads run one at a time through `useReadQueue` (the controller settles one page per
 * request): the invocation list first, then the three evidence lists for the selection.
 * @param props - the shell's segment view contract.
 * @returns the two body cells (or one, with the inspector in a sheet, below 820px).
 */
export function WorkView({ t, state, controller, projectId, openSegment }: SegmentViewProps): ReactNode {
  useEffect(() => { ensurePagesStyle(); }, []);
  const narrow = useNarrowPane();
  const cache = usePageCache(state, projectId);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [sheetOpen, setSheetOpen] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  const listPage = cache.get(LIST_QUERY);
  const rows = useMemo(() => orderInvocations((listPage?.items ?? []).map(flatRecord)), [listPage]);
  const invocationIds = rows.map(row => idOf(row)).filter((value): value is string => value !== undefined);
  const selected = (selectedId === undefined ? undefined : rows.find(row => idOf(row) === selectedId)) ?? rows[0];
  const activeId = selected === undefined ? undefined : idOf(selected);

  const attemptQuery = useMemo<Query | undefined>(() => activeId === undefined ? undefined : { kind: "list", object_kind: "attempt", invocation_id: activeId }, [activeId]);
  const contributionQuery = useMemo<Query | undefined>(() => activeId === undefined ? undefined : { kind: "list", object_kind: "contribution", invocation_id: activeId }, [activeId]);
  const checkQuery = useMemo<Query | undefined>(() => activeId === undefined ? undefined : { kind: "list", object_kind: "check", invocation_id: activeId }, [activeId]);

  const attempts = cache.get(attemptQuery);
  const contributions = cache.get(contributionQuery);
  const checks = cache.get(checkQuery);

  const ready = state.connected && projectId !== "" && state.selected?.project_id === projectId;
  const read = useCallback((query: Query, next?: boolean) => { void controller.read(query, next ?? false); }, [controller]);
  const queue = useMemo(() => [LIST_QUERY, attemptQuery, contributionQuery, checkQuery].filter((query): query is Query => query !== undefined), [attemptQuery, contributionQuery, checkQuery]);
  useReadQueue(read, ready, queue, query => cache.get(query) !== undefined, projectId);
  const more = useMore(read, LIST_QUERY, state, listPage);

  const loading = listPage === undefined && (state.loading || ready);
  const canDecide = ready && controller.canManage("decide");
  const decisionGate = t("workDecisionModelTool");

  /** Move the list's roving selection with the arrow keys; Enter/Space already activates. */
  const onRowKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("button.ens-page-pick") ?? [])];
    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : index + (event.key === "ArrowDown" ? 1 : -1);
    const target = buttons[Math.max(0, Math.min(buttons.length - 1, nextIndex))];
    if (target === undefined) return;
    target.focus();
    target.click();
  };

  const pick = (id: string): void => {
    setSelectedId(id);
    if (narrow) setSheetOpen(true);
  };

  /**
   * Three columns, not four.
   *
   * A 300px master cannot hold status + title + identity + goal as four columns: measured at
   * 900px, the title was squeezed to ~40px and broke mid-word ("Make / cache / inval /
   * idat / ion") — the same defect class the direction-B mockup was rejected for. The goal
   * excerpt therefore sits on the row's second line, under its own title: the same fact, in
   * the same row, at the row's natural height. Direction-c-tab.md §9.1 records this exact
   * fix for this list ("rows wrap to two lines, natural height, not hard ellipsis").
   */
  const columns: readonly TableColumn[] = [
    { key: "state", header: t("status"), width: "1%", align: "start" },
    { key: "title", header: t("titleField") },
    { key: "meta", header: t("identifier"), width: "92px", align: "end" },
  ];
  const tableRows: readonly TableRowData[] = rows.map((row, index) => {
    const id = idOf(row);
    const revision = typeof row.object_revision === "number" ? row.object_revision : undefined;
    const lifecycle = text(row.lifecycle) ?? text(row.status);
    const goal = excerpt(text(row.goal) ?? text(row.deliverable), 140);
    return {
      id: id ?? `row-${index}`,
      selected: id !== undefined && id === activeId,
      data: { "data-index": String(index) },
      cells: {
        state: lifecycle !== undefined ? <StatusPill tone={stateTone(lifecycle)}>{lifecycle}</StatusPill> : <span className="ens-page-muted">—</span>,
        title: (
          <span className="ens-page-cells">
            <button type="button" className="ens-page-pick" aria-current={id !== undefined && id === activeId} onClick={() => { if (id !== undefined) pick(id); }} onKeyDown={event => { onRowKeyDown(event, index); }}>
              {text(row.title) ?? id ?? `#${index + 1}`}
            </button>
            {goal !== undefined ? <span className="ens-page-excerpt">{goal}</span> : null}
          </span>
        ),
        meta: (
          <span className="ens-page-cells">
            {revision !== undefined ? <span className="ens-page-mono">rev {revision}</span> : null}
            {id !== undefined ? <span className="ens-page-mono ens-page-col-id" title={id}>{shortId(id)}</span> : null}
          </span>
        ),
      },
    };
  });

  const masterContents = (
    <>
      <div className="ens-page-head">
        <span>{t("workInvocations")}</span>
        <span className="ens-page-head-gap" />
        <span>{rows.length} {t("workCount")}</span>
      </div>
      <div className="ens-page-scroll">
        {loading ? (
          <div style={{ padding: "12px" }}><Skeleton rows={5} label={t("statePending")} /></div>
        ) : rows.length === 0 ? (
          <EmptyState title={t("workEmptyTitle")}>{t("workEmptyBody")}</EmptyState>
        ) : (
          <Table columns={columns} rows={tableRows} ariaLabel={`${t("workInvocations")} — ${t("workCount")}`} />
        )}
      </div>
      <div className="ens-page-foot">
        <span>{rows.length} {t("workCount")}</span>
        <span className="ens-page-row" style={{ gap: "var(--ens-space-3)" }}>
          {/* A 390px pane shows the list only, so the inspector is opened explicitly rather
              than by discovering that a row does it. Absent at >=820px, where the inspector
              is already a column. */}
          {narrow && selected !== undefined ? <Button variant="secondary" size="sm" onClick={() => { setSheetOpen(true); }}>{t("workOpenDetail")}</Button> : null}
          {more.available ? <Button variant="secondary" size="sm" busy={more.busy} onClick={more.more}>{t("continueAction")}</Button> : null}
        </span>
      </div>
    </>
  );

  const inspector = (
    <div className="ens-page-inspector">
      <Inspector
        t={t}
        selected={selected}
        attempts={attempts}
        contributions={contributions}
        checks={checks}
        detailReady={ready}
        canDecide={canDecide}
        decisionGate={decisionGate}
        onSwitch={() => {
          if (narrow) { setSheetOpen(false); return; }
          const first = listRef.current?.querySelector<HTMLButtonElement>(`button.ens-page-pick[aria-current="true"]`) ?? listRef.current?.querySelector<HTMLButtonElement>("button.ens-page-pick");
          first?.focus();
        }}
        onHistory={() => { openSegment("audit"); }}
      />
    </div>
  );

  if (narrow) {
    return (
      <div className="ens-page-master" ref={listRef}>
        {masterContents}
        <Sheet open={sheetOpen} onClose={() => { setSheetOpen(false); }} title={t("workInvocations")}>
          {inspector}
        </Sheet>
      </div>
    );
  }
  return (
    <>
      <div className="ens-page-master" ref={listRef}>{masterContents}</div>
      {inspector}
    </>
  );
}
