/**
 * Materials — artifacts, and one artifact's inert preview beside the list.
 *
 * The master column lists artifacts with their kind, stored title, identity and object
 * revision, plus a content-mode control: **Original bytes** is a real button whose text is
 * exactly that string (it is the shipped gate's anchor, so it keeps its words), and the
 * preview mode sits beside it. Pressing it re-reads the same artifact with
 * `content_mode: "bytes"`, which the controller pins to the same read revision.
 *
 * The preview is inert by construction. Text goes through `renderPreview` — the archive's
 * generated projection is entity-decoded and lightly formatted, an artifact's own bytes are
 * shown verbatim — and every node is a React text/heading/list node. There is no
 * `dangerouslySetInnerHTML`, no `<img>`, no link and no remote fetch anywhere in this file: an
 * artifact that happens to contain `<script>` or a URL renders as those characters. The raw
 * mode is a `<pre>` with the page's own text, so "original bytes" stays byte-faithful.
 *
 * Byte pages are never concatenated as text: the controller replaces the page on a
 * continuation, so a continuation here re-reads with the same cursor rather than appending.
 *
 * @module adapters/dsh/client/pages/materials
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { SegmentViewProps } from "../workspace.tsx";
import type { Fields, Query } from "../protocol.ts";
import { record, text } from "../protocol.ts";
import { Button, EmptyState, Mono, Sheet, Skeleton, StatusPill, Table, type TableColumn, type TableRowData } from "../ui/primitives.tsx";
import { isGeneratedProjection, renderPreview, type PreviewLine } from "../preview.ts";
import {
  byteCount, ensurePagesStyle, flatRecord, idOf, orderInvocations, shortId, stateTone,
  useMore, useNarrowPane, usePageCache, useReadQueue, type CachedPage,
} from "./table.ts";

/** The master query: every artifact in this project. */
const LIST_QUERY: Query = { kind: "list", object_kind: "artifact" };

/** How one artifact's content is being read. */
type ContentMode = "text" | "bytes";

/**
 * Render a preview body as React nodes — the inert half of the safety boundary.
 *
 * Exported because the Learning segment renders a reading page through the same function:
 * there is exactly one inert renderer in this tab, so "nothing here can execute or load a
 * resource" has one implementation to check rather than three.
 *
 * Deliberately a local copy of the discipline, not a second implementation of the rules: the
 * lines come from `renderPreview`, which is the tested pure pipeline (a generated projection
 * may be entity-decoded; original bytes must not be). This function only maps them to nodes.
 * Its output can be a text node, a `<strong>`, a heading, or a list row — nothing that can
 * execute, load a resource, or navigate.
 * @param props - the text and whether it is a generated projection.
 * @returns the inert node tree.
 */
export function InertPreview({ content, generated }: { readonly content: string; readonly generated: boolean }): ReactNode {
  const lines: readonly PreviewLine[] = renderPreview(content, generated);
  return (
    <div className="ensemble-safe-preview">
      {lines.map((line, index) => {
        const children = line.children.map((inline, position) => inline.kind === "bold"
          ? <strong key={`${index}:${position}`}>{inline.text}</strong>
          : inline.text);
        if (line.kind === "heading") return <h3 key={index}>{children}</h3>;
        if (line.kind === "bullet") return <div className="ensemble-safe-li" key={index}><span aria-hidden="true">• </span>{children}</div>;
        if (line.kind === "numbered") return <div className="ensemble-safe-li" key={index}><span aria-hidden="true">· </span>{children}</div>;
        return <p key={index}>{children}</p>;
      })}
    </div>
  );
}

/** The content page the archive returned for one artifact, if this page holds one. */
function contentOf(page: CachedPage | undefined): Fields | undefined {
  if (page === undefined) return undefined;
  for (const item of page.items) {
    if (typeof item.text === "string" || typeof item.base64 === "string") return item;
  }
  return undefined;
}

/** The artifact's declared content descriptor: `{digest, bytes, media_type}` under `content`. */
function descriptorOf(artifact: Fields | undefined): Fields | undefined {
  if (artifact === undefined) return undefined;
  return record(artifact.content) ? (artifact.content as Fields) : undefined;
}

/**
 * The materials segment.
 * @param props - the shell's segment view contract.
 * @returns the master list and the artifact inspector.
 */
export function MaterialsView({ t, state, controller, projectId, openSegment }: SegmentViewProps): ReactNode {
  useEffect(() => { ensurePagesStyle(); }, []);
  const narrow = useNarrowPane();
  const cache = usePageCache(state, projectId);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<ContentMode>("text");
  const [sheetOpen, setSheetOpen] = useState(false);

  const listPage = cache.get(LIST_QUERY);
  const rows = useMemo(() => orderInvocations((listPage?.items ?? []).map(flatRecord)), [listPage]);
  const selected = (selectedId === undefined ? undefined : rows.find(row => idOf(row) === selectedId)) ?? rows[0];
  const activeId = selected === undefined ? undefined : idOf(selected);
  const revision = selected !== undefined && typeof selected.object_revision === "number" ? selected.object_revision : undefined;

  const contentQuery = useMemo<Query | undefined>(() => activeId === undefined
    ? undefined
    : { kind: "artifact", object_id: activeId, content_mode: mode, ...(revision !== undefined ? { object_revision: revision } : {}) }, [activeId, mode, revision]);

  const contentPage = cache.get(contentQuery);
  const content = contentOf(contentPage);

  const ready = state.connected && projectId !== "" && state.selected?.project_id === projectId;
  const read = useCallback((query: Query, next?: boolean) => { void controller.read(query, next ?? false); }, [controller]);
  const queue = useMemo(() => [LIST_QUERY, contentQuery].filter((query): query is Query => query !== undefined), [contentQuery]);
  useReadQueue(read, ready, queue, query => cache.get(query) !== undefined, projectId);
  const more = useMore(read, LIST_QUERY, state, listPage);

  const loading = listPage === undefined && (state.loading || ready);
  const descriptor = descriptorOf(selected);
  const mediaType = text(content?.media_type) ?? text(descriptor?.media_type);
  const previewable = mediaType !== undefined && ["text/plain", "text/markdown"].includes(mediaType.split(";")[0] ?? "");
  const body = text(content?.text);
  const generated = content !== undefined && isGeneratedProjection(content);

  const pick = (id: string): void => {
    setSelectedId(id);
    setMode("text");
    if (narrow) setSheetOpen(true);
  };

  const columns: readonly TableColumn[] = [
    { key: "kind", header: t("kind"), width: "1%", align: "start" },
    { key: "title", header: t("titleField") },
    { key: "meta", header: t("identifier"), width: "92px", align: "end" },
  ];
  const tableRows: readonly TableRowData[] = rows.map((row, index) => {
    const id = idOf(row);
    const revisionValue = typeof row.object_revision === "number" ? row.object_revision : undefined;
    const kind = text(row.kind);
    return {
      id: id ?? `artifact-${index}`,
      selected: id !== undefined && id === activeId,
      cells: {
        kind: kind !== undefined ? <StatusPill tone={stateTone(kind)} plain>{kind}</StatusPill> : <span className="ens-page-muted">—</span>,
        title: (
          <button type="button" className="ens-page-pick" aria-current={id !== undefined && id === activeId} onClick={() => { if (id !== undefined) pick(id); }}>
            {text(row.title) ?? id ?? `#${index + 1}`}
          </button>
        ),
        meta: (
          <span className="ens-page-cells">
            {id !== undefined ? <span className="ens-page-mono ens-page-col-id" title={id}>{shortId(id)}</span> : null}
            {revisionValue !== undefined ? <span className="ens-page-mono">rev {revisionValue}</span> : null}
          </span>
        ),
      },
    };
  });

  const masterContents = (
    <>
      <div className="ens-page-head">
        <span>{t("materialsArtifacts")}</span>
        <span className="ens-page-head-gap" />
        <span>{rows.length} {t("workCount")}</span>
      </div>
      <div className="ens-page-scroll">
        {loading ? (
          <div style={{ padding: "12px" }}><Skeleton rows={5} label={t("statePending")} /></div>
        ) : rows.length === 0 ? (
          <EmptyState title={t("materialsEmptyTitle")}>{t("materialsEmptyBody")}</EmptyState>
        ) : (
          <Table columns={columns} rows={tableRows} ariaLabel={`${t("materialsArtifacts")} — ${t("workCount")}`} />
        )}
      </div>
      <div className="ens-page-foot">
        <span>{rows.length} {t("workCount")}</span>
        <span className="ens-page-row" style={{ gap: "var(--ens-space-3)" }}>
          {narrow && selected !== undefined ? <Button variant="secondary" size="sm" onClick={() => { setSheetOpen(true); }}>{t("workOpenDetail")}</Button> : null}
          {more.available ? <Button variant="secondary" size="sm" busy={more.busy} onClick={more.more}>{t("continueAction")}</Button> : null}
        </span>
      </div>
    </>
  );

  const inspector = (
    <div className="ens-page-inspector">
      {selected === undefined ? (
        <div className="ens-page-pad">
          <EmptyState title={t("materialsSelectTitle")}>{t("materialsSelectBody")}</EmptyState>
        </div>
      ) : (
        <div className="ens-page-pad">
          <div className="ens-page-stack">
            <div className="ens-page-row" style={{ alignItems: "flex-start" }}>
              <h2 className="ens-page-title" style={{ flex: "1 1 240px" }}>{text(selected.title) ?? t("artifacts")}</h2>
              {text(selected.kind) !== undefined ? <StatusPill tone={stateTone(text(selected.kind))} plain>{text(selected.kind)}</StatusPill> : null}
            </div>
            <div className="ens-page-row">
              {activeId !== undefined ? <Mono value={activeId} label={t("objectId")} copiedLabel={t("saved")} /> : null}
              {revision !== undefined ? <span className="ens-page-mono">{t("revision")} {revision}</span> : null}
            </div>
          </div>

          <div className="ens-page-row" role="group" aria-label={t("materialsMode")}>
            <Button variant={mode === "text" ? "secondary" : "ghost"} size="sm" aria-pressed={mode === "text"} onClick={() => { setMode("text"); }}>{t("preview")}</Button>
            <Button variant={mode === "bytes" ? "secondary" : "ghost"} size="sm" aria-pressed={mode === "bytes"} onClick={() => { setMode("bytes"); }}>{t("original")}</Button>
          </div>

          {content === undefined ? (
            <Skeleton rows={4} label={t("statePending")} />
          ) : mode === "bytes" ? (
            <div className="ens-page-stack">
              <p className="ens-page-muted">{t("rawNotice")}</p>
              <pre className="ens-page-raw">{body ?? text(content.base64) ?? ""}</pre>
            </div>
          ) : body === undefined ? (
            <p className="ens-page-muted">{t("unsafePreview")}</p>
          ) : !previewable ? (
            <p className="ens-page-muted">{t("unsafePreview")}</p>
          ) : (
            <div className="ens-page-preview">
              <InertPreview content={body} generated={generated} />
            </div>
          )}

          <dl className="ens-dl">
            <dt>{t("digest")}</dt>
            <dd>{text(descriptor?.digest) !== undefined ? <Mono value={text(descriptor?.digest)!} label={t("digest")} copiedLabel={t("saved")} /> : <span className="ens-page-muted">—</span>}</dd>
            <dt>{t("bytes")}</dt>
            <dd>{typeof descriptor?.bytes === "number" ? `${byteCount(descriptor.bytes)} (${String(descriptor.bytes)} ${t("bytesUnit")})` : <span className="ens-page-muted">—</span>}</dd>
            <dt>{t("kind")}</dt>
            <dd>{mediaType ?? <span className="ens-page-muted">—</span>}</dd>
            <dt>{t("revision")}</dt>
            <dd>{revision ?? <span className="ens-page-muted">—</span>}</dd>
          </dl>

          <div className="ens-page-row" style={{ justifyContent: "space-between" }}>
            <span className="ens-page-muted">{t("workRecordsFoot")}</span>
            <Button variant="ghost" size="sm" onClick={() => { openSegment("audit"); }}>{t("workHistoryLink")}</Button>
          </div>
        </div>
      )}
    </div>
  );

  if (narrow) {
    return (
      <div className="ens-page-master">
        {masterContents}
        <Sheet open={sheetOpen} onClose={() => { setSheetOpen(false); }} title={t("materialsArtifacts")}>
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
