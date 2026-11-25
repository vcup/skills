/**
 * Learning — the merged surface: Lessons and Reading, as two scopes of one master list.
 *
 * Both lists render immediately, which is the point of merging them. Neither needs a typed
 * identity to start:
 *
 * - **Lessons** are read with `lessonQuery({task: "", search: "", domain: "", status})` — the
 *   documented browse shape. An empty task context means "unknown applicability", which the
 *   archive returns and labels rather than silently matching, so every lesson arrives with a
 *   status pill and an applicability pill, and `unknown` is stated in words, not colour. Task
 *   context, a domain id and free text sit behind one disclosure: refining is available, but
 *   it is not the entry gate.
 * - **Reading** is domain-bound by the wire contract (`{kind:"reading", domain_id}`), so the
 *   domain list is read first (`{kind:"list", object_kind:"domain"}`) and the first domain is
 *   selected for the reader. The domain is a `<select>` over what the archive already holds,
 *   never a typed id.
 *
 * A lesson arrives wrapped (`{lesson, status, applicability, reasons, snippet}`), so the
 * record is flattened out of the wrapper. A reading page arrives as rendered Markdown
 * (`{selection, media_type, text}`) and is rendered through `InertPreview`, the same inert
 * renderer the Materials segment uses — there is one implementation of that guarantee.
 *
 * @module adapters/dsh/client/pages/learning
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { SegmentViewProps } from "../workspace.tsx";
import type { Fields, Query } from "../protocol.ts";
import { text } from "../protocol.ts";
import { Badge, Button, Disclosure, EmptyState, Field, Input, Select, Sheet, Skeleton, StatusPill, Table, type TableColumn, type TableRowData } from "../ui/primitives.tsx";
import { lessonQuery } from "../query-builder.ts";
import { InertPreview } from "./materials.tsx";
import {
  ensurePagesStyle, excerpt, flatRecord, idOf, shortId, stateTone,
  useMore, useNarrowPane, usePageCache, useReadQueue,
} from "./table.ts";

/** One scope of the merged list. */
type Scope = "lessons" | "reading";

/** The domain catalogue: what Reading selects from, never a typed id. */
const DOMAINS_QUERY: Query = { kind: "list", object_kind: "domain" };

/** The lesson statuses the archive defines, in its own order. */
const STATUSES = ["supported", "proposed", "contested", "retired"] as const;

/** The filter fields, as one value, so one refinement is one query identity. */
interface Refinement {
  readonly task: string;
  readonly search: string;
  readonly domain: string;
  readonly status: string;
}

const EMPTY_REFINEMENT: Refinement = { task: "", search: "", domain: "", status: "supported" };

/**
 * The compact word for one applicability verdict, for the 300px list column.
 *
 * The full sentence ("Unknown applicability — evaluate before use") is right in the
 * inspector and far too wide for a row: measured at 900px it overflowed its pill into the
 * title cell and the two texts overlapped. The short word is still a word, never colour
 * alone, and the inspector states the reasoning behind it.
 * @param value - the verdict from the lesson match.
 * @param t - the translator.
 * @returns the label.
 */
function applicabilityLabel(value: string, t: SegmentViewProps["t"]): string {
  if (value === "unknown") return t("learningShortUnknown");
  if (value === "mismatch") return t("learningShortMismatch");
  return t("learningShortMatched");
}

/**
 * The learning segment.
 * @param props - the shell's segment view contract.
 * @returns the master list and the record's inspector.
 */
export function LearningView({ t, state, controller, projectId }: SegmentViewProps): ReactNode {
  useEffect(() => { ensurePagesStyle(); }, []);
  const narrow = useNarrowPane();
  const cache = usePageCache(state, projectId);
  const [scope, setScope] = useState<Scope>("lessons");
  const [refinement, setRefinement] = useState<Refinement>(EMPTY_REFINEMENT);
  const [domainId, setDomainId] = useState<string | undefined>(undefined);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [sheetOpen, setSheetOpen] = useState(false);

  const domainsPage = cache.get(DOMAINS_QUERY);
  const domains = useMemo(() => (domainsPage?.items ?? []).map(flatRecord), [domainsPage]);
  const activeDomain = (domainId === undefined ? undefined : domains.find(item => idOf(item) === domainId)) ?? domains[0];
  const activeDomainId = activeDomain === undefined ? undefined : idOf(activeDomain);

  const lessonRead = useMemo(() => lessonQuery({ task: refinement.task, search: refinement.search, domain: refinement.domain, status: refinement.status }), [refinement]);
  const readingQuery = useMemo<Query | undefined>(() => activeDomainId === undefined ? undefined : { kind: "reading", domain_id: activeDomainId }, [activeDomainId]);
  const listQuery: Query | undefined = scope === "lessons" ? lessonRead : readingQuery;
  const listPage = cache.get(listQuery);

  const records = useMemo(() => {
    if (listPage === undefined) return [];
    // A reading page's prose items are rendered Markdown, not records; its domain record is
    // the one row worth naming. Lessons arrive as wrapper + record, which `flatRecord` merges.
    if (scope === "reading") return listPage.items.filter(item => text(item.text) === undefined).map(flatRecord);
    return listPage.items.map(flatRecord);
  }, [listPage, scope]);

  const selected = (selectedId === undefined ? undefined : records.find(item => idOf(item) === selectedId)) ?? records[0];
  const activeId = selected === undefined ? undefined : idOf(selected);

  const ready = state.connected && projectId !== "" && state.selected?.project_id === projectId;
  const read = useCallback((query: Query, next?: boolean) => { void controller.read(query, next ?? false); }, [controller]);
  const queue = useMemo(() => (listQuery === undefined ? [DOMAINS_QUERY] : [DOMAINS_QUERY, listQuery]), [listQuery]);
  useReadQueue(read, ready, queue, query => cache.get(query) !== undefined, projectId);
  const more = useMore(read, listQuery ?? DOMAINS_QUERY, state, listPage);

  const loading = (listQuery !== undefined && listPage === undefined) || (scope === "reading" && domainsPage === undefined);
  const reading = listPage === undefined
    ? undefined
    : listPage.items.map(item => text(item.text)).filter((value): value is string => value !== undefined).join("\n\n");

  const pick = (id: string): void => {
    setSelectedId(id);
    if (narrow) setSheetOpen(true);
  };

  const columns: readonly TableColumn[] = [
    { key: "state", header: t("status"), width: "1%", align: "start" },
    { key: "title", header: t("titleField") },
    { key: "meta", header: t("identifier"), width: "92px", align: "end" },
  ];
  const tableRows: readonly TableRowData[] = records.map((item, index) => {
    const id = idOf(item);
    const status = text(item.status);
    const applicability = text(item.applicability);
    const revision = typeof item.object_revision === "number" ? item.object_revision : undefined;
    return {
      id: id ?? `learning-${index}`,
      selected: id !== undefined && id === activeId,
      cells: {
        // The status column holds ONE pill (two nowrap pills in a 1% column overran the
        // title cell); applicability states itself on the row's second line instead.
        state: scope === "lessons"
          ? (status !== undefined ? <StatusPill tone={stateTone(status)}>{status}</StatusPill> : <span className="ens-page-muted">—</span>)
          : <StatusPill tone={stateTone(text(item.kind))} plain>{text(item.kind) ?? "—"}</StatusPill>,
        title: (
          <span className="ens-page-cells">
            <button type="button" className="ens-page-pick" aria-current={id !== undefined && id === activeId} onClick={() => { if (id !== undefined) pick(id); }}>
              {text(item.title) ?? text(item.summary) ?? id ?? `#${index + 1}`}
            </button>
            {scope === "lessons" && applicability !== undefined
              ? <span className="ens-page-row" style={{ gap: "var(--ens-space-2)" }}>
                  <StatusPill tone={stateTone(applicability)} plain>{applicabilityLabel(applicability, t)}</StatusPill>
                </span>
              : null}
          </span>
        ),
        meta: (
          <span className="ens-page-cells">
            {id !== undefined ? <span className="ens-page-mono ens-page-col-id" title={id}>{shortId(id)}</span> : null}
            {revision !== undefined ? <span className="ens-page-mono">rev {revision}</span> : null}
          </span>
        ),
      },
    };
  });

  const masterContents = (
    <>
      <div className="ens-page-head">
        <span>{scope === "lessons" ? t("learningLessons") : t("learningReading")}</span>
        <span className="ens-page-head-gap" />
        <span>{records.length} {t("workCount")}</span>
      </div>
      <div className="ens-page-picker">
        <div className="ens-page-row" role="group" aria-label={t("learningScope")}>
          <Button variant={scope === "lessons" ? "secondary" : "ghost"} size="sm" aria-pressed={scope === "lessons"} onClick={() => { setScope("lessons"); setSelectedId(undefined); }}>{t("learningLessons")}</Button>
          <Button variant={scope === "reading" ? "secondary" : "ghost"} size="sm" aria-pressed={scope === "reading"} onClick={() => { setScope("reading"); setSelectedId(undefined); }}>{t("learningReading")}</Button>
        </div>
        {scope === "reading" ? (
          <Field label={t("domain")} help={domains.length === 0 ? t("learningNoDomainsHint") : undefined}>
            {aria => (
              <Select
                {...aria}
                value={activeDomainId ?? ""}
                disabled={domains.length === 0}
                onChange={event => { setDomainId(event.target.value === "" ? undefined : event.target.value); setSelectedId(undefined); }}
              >
                {domains.length === 0 ? <option value="">{t("learningNoDomains")}</option> : null}
                {domains.map(item => {
                  const id = idOf(item);
                  return id === undefined ? null : <option key={id} value={id}>{text(item.title) ?? id}</option>;
                })}
              </Select>
            )}
          </Field>
        ) : (
          <Disclosure summary={t("learningRefine")}>
            <div className="ens-page-stack">
              <Field label={t("taskContext")} help={t("taskContextHint")}>
                {aria => <Input {...aria} value={refinement.task} onChange={event => { setRefinement(current => ({ ...current, task: event.target.value })); }} />}
              </Field>
              <Field label={t("search")}>
                {aria => <Input {...aria} type="search" value={refinement.search} onChange={event => { setRefinement(current => ({ ...current, search: event.target.value })); }} />}
              </Field>
              <Field label={t("status")}>
                {aria => (
                  <Select {...aria} value={refinement.status} onChange={event => { setRefinement(current => ({ ...current, status: event.target.value })); }}>
                    {STATUSES.map(item => <option key={item} value={item}>{t(item)}</option>)}
                  </Select>
                )}
              </Field>
            </div>
          </Disclosure>
        )}
      </div>
      <div className="ens-page-scroll">
        {loading ? (
          <div style={{ padding: "12px" }}><Skeleton rows={4} label={t("statePending")} /></div>
        ) : records.length === 0 ? (
          <EmptyState title={scope === "lessons" ? t("learningNoLessonsTitle") : t("learningNoReadingTitle")}>
            {scope === "lessons" ? t("learningNoLessonsBody") : t("learningNoReadingBody")}
          </EmptyState>
        ) : (
          <Table columns={columns} rows={tableRows} ariaLabel={`${scope === "lessons" ? t("learningLessons") : t("learningReading")} — ${t("workCount")}`} />
        )}
      </div>
      <div className="ens-page-foot">
        <span>{records.length} {t("workCount")}</span>
        <span className="ens-page-row" style={{ gap: "var(--ens-space-3)" }}>
          {narrow ? <Button variant="secondary" size="sm" onClick={() => { setSheetOpen(true); }}>{t("workOpenDetail")}</Button> : null}
          {more.available ? <Button variant="secondary" size="sm" busy={more.busy} onClick={more.more}>{t("continueAction")}</Button> : null}
        </span>
      </div>
    </>
  );

  const inspector = (
    <div className="ens-page-inspector">
      {scope === "reading" ? (
        <div className="ens-page-pad">
          <div className="ens-page-stack">
            <h2 className="ens-page-title">{activeDomain === undefined ? t("learningReading") : text(activeDomain.title) ?? t("reading")}</h2>
            {activeDomainId !== undefined ? <span className="ens-page-mono">{activeDomainId}</span> : null}
          </div>
          {reading === undefined ? (
            <Skeleton rows={4} label={t("statePending")} />
          ) : reading === "" ? (
            <p className="ens-page-muted">{t("learningNoReadingBody")}</p>
          ) : (
            <div className="ens-page-preview"><InertPreview content={reading} generated /></div>
          )}
          <p className="ens-page-muted">{t("learningReadingFoot")}</p>
        </div>
      ) : selected === undefined ? (
        <div className="ens-page-pad">
          <EmptyState title={t("learningSelectTitle")}>{t("learningSelectBody")}</EmptyState>
        </div>
      ) : (
        <div className="ens-page-pad">
          <div className="ens-page-stack">
            <div className="ens-page-row" style={{ alignItems: "flex-start" }}>
              <h2 className="ens-page-title" style={{ flex: "1 1 240px" }}>{text(selected.title) ?? t("lessons")}</h2>
              {text(selected.status) !== undefined ? <StatusPill tone={stateTone(text(selected.status))}>{text(selected.status)}</StatusPill> : null}
            </div>
            <div className="ens-page-row">
              {activeId !== undefined ? <span className="ens-page-mono">{activeId}</span> : null}
              {typeof selected.object_revision === "number" ? <span className="ens-page-mono">{t("revision")} {String(selected.object_revision)}</span> : null}
              {text(selected.applicability) !== undefined ? <Badge tone={stateTone(text(selected.applicability))}>{applicabilityLabel(text(selected.applicability)!, t)}</Badge> : null}
            </div>
          </div>
          <dl className="ens-dl">
            {text(selected.trigger) !== undefined ? (<><dt>{t("learningTrigger")}</dt><dd>{text(selected.trigger)}</dd></>) : null}
            {text(selected.action) !== undefined ? (<><dt>{t("learningAction")}</dt><dd>{text(selected.action)}</dd></>) : null}
            {text(selected.counterexamples) !== undefined && text(selected.counterexamples) !== "" ? (<><dt>{t("learningCounterexamples")}</dt><dd>{text(selected.counterexamples)}</dd></>) : null}
            {text(selected.invalidation_condition) !== undefined ? (<><dt>{t("learningInvalidation")}</dt><dd>{text(selected.invalidation_condition)}</dd></>) : null}
          </dl>
          {Array.isArray(selected.reasons) ? (
            <Disclosure summary={t("learningApplicability")}>
              <ul className="ens-page-prose" style={{ margin: 0, paddingInlineStart: "1.2em" }}>
                {selected.reasons.filter((value): value is string => typeof value === "string").map((reason, index) => <li key={index}>{reason}</li>)}
              </ul>
            </Disclosure>
          ) : null}
          <p className="ens-page-muted">{excerpt(text(selected.snippet), 400) ?? t("learningEvidenceNote")}</p>
          <p className="ens-page-muted">{t("workRecordsFoot")}</p>
        </div>
      )}
    </div>
  );

  if (narrow) {
    return (
      <div className="ens-page-master">
        {masterContents}
        <Sheet open={sheetOpen} onClose={() => { setSheetOpen(false); }} title={scope === "lessons" ? t("learningLessons") : t("learningReading")}>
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

/** Every field a reading page may carry, named for the compiler rather than left implicit. */
export type ReadingItems = readonly Fields[];
