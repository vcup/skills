import { useEffect, useState, type ReactNode } from "react";
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from "@deepseek-ai/dsh-client-ui-slots";
import type {} from "@deepseek-ai/dsh-client-ui-layout/client";
// Declares the global slot props this panel consumes (`useWorkspaces`), the same
// declaration-merge the shipped Workspace UI relies on. Without this import the hook
// exists at runtime but not in the types, and casting it would be inventing a contract.
import type {} from "@deepseek-ai/dsh-client-ui-workspace/client";
import { EnvironmentPane, type EnvironmentActions } from "./environment.tsx";
import { WorkspaceController, type Snapshot, type View, type OperationOutcome } from "./controller.ts";
import { accessActions, effectiveFields, formPayload, maintenanceActions, management, type FormField, type ManagementAction } from "./management.ts";
import { AdvancedJson, LimitsEditor, OwnerReadGrant, RightsEditor, ScopeEditor, SelectionEditor, SubjectEditor } from "./fields.tsx";
import { Meta, RecordCard } from "./record-cards.tsx";
import { en, type LocaleKey, type Translate } from "./locales.ts";
import { record, text, deploymentSourceWorld, locationWorld, type Fields, type Json, type ProjectCard, type Query } from "./protocol.ts";
import { isGeneratedProjection, renderPreview, type PreviewLine } from "./preview.ts";
import { commitSummary } from "./preview-summary.ts";
import { bindOnSuccess, isCurrent, type BoundSubmit, type PendingSubmit } from "./submit-binding.ts";
import { sourceDescriptor, type WorkspaceChoice } from "./workspaces.ts";
const outcome = (state: Snapshot): OperationOutcome | undefined => state.outcome;

/**
 * The actions the keyed page receives.
 *
 * This is the contract `inject` hands the runtime, so every action the UI calls must
 * be listed: a missing entry is not a cosmetic type error, it means that control has
 * no wiring at all at runtime. `destinations`/`grants` are included for exactly that
 * reason — the replica picker and the revoke helper both depend on them.
 */
export type WorkspaceActions = Pick<WorkspaceController, "approve" | "choose" | "select" | "navigate" | "refreshProjects" | "refreshView" | "read" | "canManage" | "prepare" | "cancelPreview" | "submit" | "receipt" | "readDestinations"> & EnvironmentActions & { readonly grants: () => Promise<void> };
/** Native Workspace rows the Host registry actually holds, so binding never asks for an internal id. */
export interface WorkspaceInjected {
  readonly hooks: { readonly workspace: HostObservable<Snapshot> };
  readonly workspaces: { readonly available: boolean; readonly choices: readonly WorkspaceChoice[] };
  readonly controller: WorkspaceActions;
}
export type WorkspaceProps = PropsRuntime<"main"> & InjectFace<WorkspaceInjected> & PropsLocale<"ensemble.workspace">;
const views: readonly View[] = ["work", "materials", "reading", "lessons", "history", "projects", "maintenance"];
const styles = `.ensemble-workspace{height:100%;overflow:auto;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:24px 28px 48px;padding-inline-start:max(28px,var(--dsh-frame-leading-clearance,0px));font:14px/1.6 system-ui,sans-serif}.ensemble-workspace *{box-sizing:border-box}.ensemble-workspace h1{font-size:26px;margin:0}.ensemble-workspace h2{font-size:20px}.ensemble-workspace h3{font-size:16px;margin:0 0 8px}.ensemble-workspace p{margin:8px 0}.ensemble-workspace header,.ensemble-toolbar,.ensemble-tabs{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.ensemble-workspace header{justify-content:space-between;margin-bottom:20px}.ensemble-tabs{border-bottom:1px solid var(--dsw-alias-border-l2);margin:18px 0}.ensemble-workspace button,.ensemble-workspace input,.ensemble-workspace select,.ensemble-workspace textarea{font:inherit;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);padding:8px 12px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}.ensemble-workspace button{cursor:pointer}.ensemble-workspace button:disabled{opacity:.5;cursor:not-allowed}.ensemble-workspace button[aria-current=page],.ensemble-workspace button[aria-pressed=true]{background:var(--dsw-alias-bg-module-platform);border-color:var(--dsw-alias-border-selected)}.ensemble-workspace label{display:grid;gap:4px}.ensemble-workspace .ensemble-checkbox{display:flex;align-items:center}.ensemble-workspace textarea{min-height:90px;width:100%}.ensemble-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:16px;margin:18px 0}.ensemble-card{border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);padding:18px;background:var(--dsw-alias-bg-layer-1);overflow-wrap:anywhere}.ensemble-muted{color:var(--dsw-alias-label-secondary)}.ensemble-banner{border-inline-start:4px solid var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-interactive-bg-hover);padding:12px 16px;margin:12px 0;overflow-wrap:anywhere}.ensemble-badge{display:inline-block;padding:2px 8px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-interactive-bg-hover-solid);margin-inline-end:6px}.ensemble-workspace pre{white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%;background:var(--dsw-alias-markdown-code-block);padding:16px;border-radius:var(--dsw-radius-sm)}.ensemble-workspace dl{display:contents}.ensemble-workspace dt{color:var(--dsw-alias-label-secondary)}.ensemble-workspace dd{margin:0;overflow-wrap:anywhere}.ensemble-meta{display:grid;grid-template-columns:minmax(100px,180px) minmax(0,1fr);gap:4px 14px;align-items:baseline}.ensemble-workspace fieldset{border:0;padding:0;margin:0}.ensemble-workspace details{margin:8px 0}.ensemble-form{display:grid;gap:14px;max-width:780px}.ensemble-workspace :focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}.ensemble-safe-preview{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55}.ensemble-safe-preview p{margin:6px 0}.ensemble-safe-li{margin:4px 0;padding-inline-start:1em}.ensemble-workspace ul{list-style:disc;margin:4px 0 8px;padding-inline-start:24px}.ensemble-workspace ul ul{list-style:circle}.ensemble-workspace ul ul ul{list-style:square}.ensemble-workspace li{margin:2px 0}.ensemble-field{display:grid;gap:4px}.ensemble-field-label{font-weight:600}.ensemble-field-control{display:block}.ensemble-field-hint{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}.ensemble-required{color:var(--dsw-alias-state-warn-primary)}.ensemble-limits{display:grid;grid-template-columns:1fr;gap:10px}.ensemble-limit-control{display:flex;align-items:center;gap:8px}.ensemble-limit-control input{flex:1;min-width:0}.ensemble-advanced{border:1px dashed var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);padding:8px 10px}.ensemble-advanced summary{cursor:pointer;color:var(--dsw-alias-label-secondary)}.ensemble-rights{display:grid;gap:6px}.ensemble-rights legend{font-weight:600;padding:0}.ensemble-rights-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,200px),1fr));gap:6px 12px}.ensemble-scope{display:flex;gap:8px;align-items:center}.ensemble-copy{display:inline-flex;align-items:center;gap:6px;max-width:100%;min-width:0}.ensemble-hex{display:inline-block;font-family:var(--dsh-font-family-code,monospace);white-space:nowrap;overflow-wrap:normal;max-width:100%;overflow-x:auto}.ensemble-copy-btn{display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:28px;padding:0 6px;font:inherit;cursor:pointer;flex:0 0 auto}.ensemble-subject{display:grid;gap:6px}@media(max-width:640px){.ensemble-workspace{padding:16px}.ensemble-meta{grid-template-columns:1fr}.ensemble-workspace header{align-items:flex-start}}`;
function label(key: string, t: Translate): string { return key in en ? t(key as LocaleKey) : key.replaceAll("_", " "); }

/** Map a raw protocol field name (what `formPayload` throws) to a human-readable error. */
function invalidLabel(name: string, t: Translate): string {
  if (name === "destination_handle" || name === "backup_handle" || name === "source_handle" || name === "root_handle") return t("handleExpired");
  if (name in en) return t(name as LocaleKey);
  return t("fieldRequired");
}

/** Render a grant subject identity as a short, unique, human label; never hides the id. */
function subjectLabel(subject: Json | undefined, t: Translate): string {
  if (typeof subject !== "object" || subject === null) return t("subjectUnknown");
  const s = subject as Record<string, unknown>;
  if (s.kind === "owner") return `owner · ${String(s.ownerId ?? "").slice(0, 8)}`;
  if (s.kind === "session") {
    const sessionId = String(s.sessionId ?? "");
    const rootSessionId = String(s.rootSessionId ?? "");
    const sessionShort = sessionId.slice(0, 6);
    const rootShort = rootSessionId.slice(0, 6);
    return sessionId === rootSessionId ? `session · ${sessionShort}` : `session · ${sessionShort} (root ${rootShort})`;
  }
  return t("subjectUnknown");
}

/** A number that is an epoch-milliseconds timestamp (plausible range). */
function epochMs(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < 9_000_000_000_000 ? value : undefined;
}

/** Plain-string form of an absolute epoch ms, for tests and display. */
export function formatEpoch(value: number): string {
  return new Date(value).toLocaleString();
}

/** Plain-string form of a relative duration in ms, for tests and display. */
export function formatDuration(value: number): string {
  const s = Math.round(Math.max(0, value) / 1000);
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`;
}

/** Human + relative time for an absolute epoch-ms timestamp, with the raw value kept as `title`. */
function humanEpoch(value: number, t: Translate): ReactNode {
  const rel = (() => {
    const diff = value - Date.now();
    const abs = Math.abs(diff);
    const unit = abs < 60_000 ? "s" : abs < 3_600_000 ? "m" : abs < 86_400_000 ? "h" : "d";
    const num = unit === "s" ? Math.round(abs / 1000) : unit === "m" ? Math.round(abs / 60_000) : unit === "h" ? Math.round(abs / 3_600_000) : Math.round(abs / 86_400_000);
    return `${diff >= 0 ? "in" : ""} ${num}${unit}`;
  })();
  return <span title={String(value)}>{formatEpoch(value)} <span className="ensemble-muted">({rel})</span></span>;
}

/** A relative duration in ms (e.g. `expires_after_ms`), shown as a human duration, never a date. */
function humanDuration(value: number): ReactNode {
  return <span title={String(value)}>{formatDuration(value)}</span>;
}

/** A long hex identity (commit/revision/digest), short-displayed but copyable verbatim. */
function shortHex(value: string): ReactNode {
  if (!/^[a-f0-9]{40,64}$/i.test(value)) return <code>{value}</code>;
  return <CopyCode value={value} display={`${value.slice(0, 10)}…${value.slice(-6)}`} />;
}

/** A copyable code value with visible + aria-live feedback; never swallows a clipboard failure. */
function CopyCode({ value, display }: { value: string; display: string }): ReactNode {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = (): void => {
    void navigator.clipboard?.writeText(value).then(
      () => setState("copied"),
      () => setState("failed"),
    );
  };
  return (
    <span className="ensemble-copy">
      <code title={value} className="ensemble-hex">{state === "failed" ? value : display}</code>
      <button type="button" className="ensemble-copy-btn" onClick={copy} aria-label={t_copy_aria(state)}>
        {state === "copied" ? "✓" : state === "failed" ? "!" : "⧉"}
      </button>
      <span aria-live="polite" role="status" className="ensemble-muted">{state === "copied" ? t_copy_done() : state === "failed" ? t_copy_failed() : ""}</span>
    </span>
  );
}

// Locale-agnostic copy labels (kept minimal, avoid new locale keys for a P3 micro-fix).
function t_copy_aria(state: "idle" | "copied" | "failed"): string {
  return state === "copied" ? "copied" : state === "failed" ? "copy failed" : "copy value";
}
function t_copy_done(): string { return "Copied"; }
function t_copy_failed(): string { return "Copy failed — value kept, select it to copy"; }

function Value({ value, t, onRef }: { value: Json | undefined; t: Translate; onRef?: (ref: Fields) => void }): ReactNode {
  if (value === undefined || value === null) return <span className="ensemble-muted">—</span>;
  if (Array.isArray(value)) return <ul>{value.map((entry, i) => <li key={i}><Value value={entry} t={t} onRef={onRef} /></li>)}</ul>;
  if (typeof value === "object" && value.kind === "object" && typeof value.object_id === "string" && typeof value.object_revision === "number" && onRef) return <button type="button" onClick={() => onRef(value)}>{value.object_id} · {t("revision")} {value.object_revision}</button>;
  if (typeof value === "object") return <dl>{Object.entries(value).map(([key, entry]) => {
    const isHex = typeof entry === "string" && /^[a-f0-9]{40,64}$/i.test(entry) && (key === "revision" || key === "digest" || key === "committed_revision" || key === "read_revision");
    const isDuration = typeof entry === "number" && (key === "expires_after_ms" || key === "validity" || key === "validity_ms");
    const isAbsoluteExpiry = typeof entry === "number" && (key === "expires" || key === "expires_at" || key === "expiresAt");
    let rendered: ReactNode = <Value value={entry} t={t} onRef={onRef} />;
    if (isDuration) rendered = humanDuration(entry as number);
    else if (isAbsoluteExpiry && epochMs(entry) !== undefined) rendered = humanEpoch(entry as number, t);
    else if (isHex) rendered = shortHex(entry as string);
    return <div key={key} className="ensemble-meta"><dt>{label(key, t)}</dt><dd>{rendered}</dd></div>;
  })}</dl>;
  return <span>{String(value)}</span>;
}
/**
 * Render a preview body as React nodes.
 *
 * The safety boundary: only a **generated projection** (no `digest`) is entity-decoded and
 * lightly formatted. Original artifact bytes (which carry a `digest`) are shown verbatim so
 * a literal `&#45;` the user wrote stays `&#45;` and the download remains byte-faithful.
 * HTML tags, image syntax, link syntax, fenced code and block quotes are never produced;
 * every node is a React text/heading/list item — no `dangerouslySetInnerHTML`.
 */
export function SafePreview({ content, generated }: { content: string; generated: boolean }): ReactNode {
  const lines: readonly PreviewLine[] = renderPreview(content, generated);
  return <div className="ensemble-safe-preview">{lines.map((line, i) => {
    const children = line.children.map((inlineNode, j) => inlineNode.kind === "bold"
      ? <strong key={`${i}:${j}`}>{inlineNode.text}</strong>
      : inlineNode.text);
    if (line.kind === "heading") return <h3 key={i}>{children}</h3>;
    if (line.kind === "bullet") return <div className="ensemble-safe-li" key={i}><span aria-hidden="true">• </span>{children}</div>;
    if (line.kind === "numbered") return <div className="ensemble-safe-li" key={i}><span aria-hidden="true">· </span>{children}</div>;
    return <p key={i}>{children}</p>;
  })}</div>;
}
function contentBytes(content: Fields): Uint8Array<ArrayBuffer> | undefined {
  if (typeof content.text === "string") return new TextEncoder().encode(content.text);
  if (typeof content.bytes === "string" || typeof content.base64 === "string") {
    try { return Uint8Array.from(atob(String(content.base64 ?? content.bytes)), char => char.charCodeAt(0)); } catch { return undefined; }
  }
  return undefined;
}
function Content({ value, t, onMode }: { value: Json; t: Translate; onMode?: (mode: "text" | "bytes") => void }): ReactNode {
  const [mode, setMode] = useState<"preview" | "original">("preview");
  const content: Fields = typeof value === "string" ? { text: value, media_type: "text/plain" } : record(value) ? value as Fields : {};
  const media = text(content.media_type) ?? "application/octet-stream";
  const string = text(content.text);
  const previewable = string !== undefined && ["text/plain", "text/markdown"].includes(media.split(";")[0]!);
  const download = (): void => {
    const bytes = contentBytes(content); if (!bytes) return;
    // No active media type: downloaded HTML/SVG is never opened in the current origin.
    const blob = new Blob([bytes], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = "ensemble-original-bytes.bin"; link.click();
    URL.revokeObjectURL(url);
  };
  return <section className="ensemble-card"><div className="ensemble-toolbar" role="group" aria-label={t("view")}>
    <button type="button" aria-pressed={mode === "preview"} onClick={() => { setMode("preview"); onMode?.("text"); }}>{t("preview")}</button>
    <button type="button" aria-pressed={mode === "original"} onClick={() => { setMode("original"); onMode?.("bytes"); }}>{t("original")}</button>
    <button type="button" disabled={!contentBytes(content)} onClick={download}>{t("download")}</button>
    <span className="ensemble-badge" aria-live="polite">{mode === "original" ? t("rawNotice") : t("preview")}</span>
  </div>
    <dl>{["digest", "bytes", "offset", "media_type"].filter(key => content[key] !== undefined).map(key => <div className="ensemble-meta" key={key}><dt>{label(key, t)}</dt><dd><code>{String(content[key])}</code></dd></div>)}</dl>
    {mode === "preview" ? previewable ? <SafePreview content={string} generated={isGeneratedProjection(content)} /> : <p>{t("unsafePreview")}</p> : <><p className="ensemble-muted">{t("rawNotice")}</p><pre>{string ?? String(content.base64 ?? "")}</pre></>}
  </section>;
}
/** A committed history entry: one revision of an object's ledger. */
export function isHistoryEntryShape(item: Fields): boolean {
  return item.committed_revision !== undefined || item.operation_id !== undefined || (item.changed !== undefined && item.action !== undefined);
}

function HistoryEntryCard({ item, t }: { item: Fields; t: Translate }): ReactNode {
  const revision = text(item.committed_revision) ?? text(item.revision) ?? "—";
  const action = text(item.action) ?? text(item.kind) ?? t("history");
  const sequence = text(item.sequence) ?? "";
  const changed = Array.isArray(item.changed) ? item.changed.length : 0;
  return <article className="ensemble-card"><h3>{t("history")} · {action}</h3>
    <dl>
      <Meta label={t("revision")} value={<code>{revision}</code>} />
      {sequence !== "" && <Meta label={t("sequence")} value={sequence} />}
      {changed > 0 && <Meta label={t("changedObjects")} value={String(changed)} />}
    </dl>
    <details><summary>{t("detail")}</summary><Value value={item} t={t} /></details>
  </article>;
}

function Rows({ items, t, open, back }: { items: readonly Fields[]; t: Translate; open: (item: Fields) => void; back?: () => void }): ReactNode {
  return <div className="ensemble-grid">{items.map((item, i) => {
    if (record(item.lesson)) item = { ...item.lesson as Fields, ...item };
    item = record(item.body) ? { ...item.body as Fields, ...item } : item;
    const id = text(item.id) ?? text(item.object_id) ?? text(item.invocation_id);
    const kind = text(item.kind);
    const isHistoryEntry = isHistoryEntryShape(item);
    if (isHistoryEntry && kind === undefined) {
      // A committed history entry: it records a change, not an object to drill into.
      return <div key={`${id ?? i}:history`} className="ensemble-record"><HistoryEntryCard item={item} t={t} />{back !== undefined && <button type="button" onClick={back}>{t("back")}</button>}</div>;
    }
    return <div key={`${id ?? i}:${String(item.object_revision ?? i)}`} className="ensemble-record">
      <RecordCard item={item} t={t} onView={open} fallback={fallbackItem => {
        // Unknown kinds fall back to the generic card; ids stay in a Details disclosure.
        const title = text(fallbackItem.title) ?? text(fallbackItem.summary) ?? text(fallbackItem.statement) ?? id ?? String(i + 1);
        return <article className="ensemble-card"><h3>{title}</h3><details><summary>{t("detail")}</summary><Value value={fallbackItem} t={t} onRef={open} /></details></article>;
      }} />
    </div>;
  })}</div>;
}
function Management({ controller, state, t, workspaces }: { controller: WorkspaceActions; state: Snapshot; t: Translate; workspaces: WorkspaceInjected["workspaces"] }): ReactNode {
  const actions = state.view === "projects" ? accessActions : maintenanceActions;
  const [action, setAction] = useState<ManagementAction>(actions[0]!);
  const [values, setValues] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState<readonly string[]>([]);
  const [pendingSubmit, setPendingSubmit] = useState<PendingSubmit | undefined>(undefined);
  const [boundSubmit, setBoundSubmit] = useState<BoundSubmit | undefined>(undefined);
  const [configuredReplicas, setConfiguredReplicas] = useState<readonly string[]>([]);
  const [approvalAction, setApprovalAction] = useState("commit_import"); const [approvalDigest, setApprovalDigest] = useState(""); const [approvalStatement, setApprovalStatement] = useState(""); const [approvalDuration, setApprovalDuration] = useState(60000);
  const [locationKind, setLocationKind] = useState("source"); const [locationPath, setLocationPath] = useState(""); const [destinationKey, setDestinationKey] = useState("");
  // The location world is a trusted deployment fact per kind, never user-typed.
  // `replica` uses the Host-local archive world (task-93 confirmed: a network replica
  // still resolves in the archive world; the deployment key, not the world, decides the
  // network branch), and is named by a declared destination key.
  const locationWorldSeam = locationKind === "replica" ? undefined : locationWorld(state.owner, locationKind as "source" | "destination" | "backup");
  const replicaWorld = state.owner?.deployment?.archiveWorld;
  const handles = (name: string): readonly string[] | undefined => name === "root_handle" ? state.owner?.root_handles : name === "source_handle" ? state.owner?.source_handles : name === "destination_handle" ? state.owner?.destination_handles : undefined;
  const source = (() => { try { const value: unknown = JSON.parse(values.source_descriptor ?? "{}"); return record(value) ? value : {}; } catch { return {}; } })();
  // The deployment's source world is a trusted Host fact, never user-typed. When it is
  // unavailable the initialize form is disabled with the reason, never a magic default.
  const worldSeam = deploymentSourceWorld(state.owner);
  const chooseWorkspace = (choice: WorkspaceChoice): void => {
    const trustedWorld = worldSeam.available ? worldSeam.sourceWorld : String(source.worldIdentity ?? "");
    setValues({ ...values, source_descriptor: JSON.stringify(sourceDescriptor(choice, trustedWorld)) });
    controller.cancelPreview();
  };

  useEffect(() => { setAction(state.selected !== undefined && state.view === "projects" ? "grant" : actions[0]!); setValues({}); setInvalid([]); setPendingSubmit(undefined); setBoundSubmit(undefined); }, [state.view, state.selected?.project_id]);
  // Auto-load the current grant inventory when a project is selected or its authority
  // epoch changes, so the revoke flow reads real rows from the current snapshot (never a
  // stale epoch's list). Loading/empty/error are shown below.
  useEffect(() => {
    if (state.selected !== undefined && state.connected && state.grants === undefined) void controller.grants();
  }, [state.selected?.project_id, state.selected?.authorization_epoch, state.connected]);
  // Auto-load declared replica destinations only while the replica purpose is being
  // selected, so the picker reads trusted key/identity from the Host instead of guessing.
  // `undefined` = not read yet; `unconfigured` = Host honestly reports none; a non-empty
  // list is the ready state. Errors surface through state.error, not a fabricated claim.
  useEffect(() => {
    if (locationKind === "replica" && state.connected && state.destinationsState === undefined) void controller.readDestinations();
  }, [locationKind, state.connected, state.destinationsState]);
  // Atomically bind the pending request to its outcome only when the same submit has
  // completed (not submitting, no error, outcome present). Reads the live snapshot, so a
  // grant that advances the epoch still pairs correctly; a new pending submit keeps the
  // old bound pair hidden (isCurrent fails) until this submit's own outcome lands.
  useEffect(() => {
    const bound = bindOnSuccess(pendingSubmit, state);
    if (bound !== undefined) setBoundSubmit(bound);
  }, [state.submitting, state.error, state.outcome, pendingSubmit]);
  // Remember a configured replica id so push/fetch can select it without hand-copying a UUID.
  useEffect(() => {
    const oc = outcome(state);
    if (oc?.kind === "replica" && !configuredReplicas.includes(oc.replica.id)) {
      setConfiguredReplicas(prev => [...prev, oc.replica.id]);
    }
  }, [state.outcome]);
  // configure_replica: derive the three fields from the selected replica capability, never
  // the purpose dropdown. destination_handle = cap.handle, expected_remote_identity = cap.identity,
  // credential_handle = "none" (file requires it; network does not read it).
  useEffect(() => {
    if (action !== "configure_replica") return;
    const chosen = (state.owner?.replica_handles ?? []).find(c => c.handle === values.destination_handle);
    const patch: Record<string, string> = { credential_handle: "none" };
    if (chosen !== undefined) {
      patch.expected_remote_identity = chosen.identity;
    }
    setValues(prev => ({ ...prev, ...patch }));
  }, [action, state.owner?.replica_handles, values.destination_handle]);
  // push_replica.local_revision must be the current trusted snapshot revision, never a
  // hand-copied head or a stale last_local_revision. It is read-only for the user.
  useEffect(() => {
    if (action === "push_replica" && state.selected !== undefined) {
      setValues(prev => ({ ...prev, local_revision: state.selected!.read_revision }));
    }
  }, [action, state.selected?.read_revision]);
  // Backup→restore and backup destination auto-fill from the trusted choose-returned
  // location capability (matching kind + not expired), so the operator never pastes a handle.
  useEffect(() => {
    const loc = state.location;
    const fresh = typeof loc?.expires_at === "number" && Number(loc.expires_at) > Date.now();
    if (!fresh || typeof loc?.handle !== "string") return;
    if (action === "restore" && loc.kind === "backup") setValues(prev => ({ ...prev, backup_handle: loc.handle as string }));
    if (action === "backup" && loc.kind === "destination") setValues(prev => ({ ...prev, destination_handle: loc.handle as string }));
  }, [action, state.location]);
  const selectedAction = actions.includes(action) ? action : (state.selected !== undefined && state.view === "projects" ? "grant" : actions[0]!);
  // What the form renders and what it submits come from this one value, so the two can
  // never disagree. `initialize` needs at least one grant whose subject is the
  // authenticated owner; the operator should not type that, and must still be free to
  // override or clear it. An earlier version computed such a grant and never used it, so
  // the control showed nothing and the payload omitted it.
  const effective = effectiveFields(selectedAction, values, state.owner?.current_owner);
  // The push local_revision is authoritative: always the current trusted snapshot revision,
  // never whatever a stale `values` entry may still hold.
  const effectiveWithHead = selectedAction === "push_replica" && state.selected !== undefined
    ? { ...effective, local_revision: state.selected.read_revision }
    : effective;
  const summary = state.preview === undefined ? undefined : commitSummary(state.preview.request, key => t(key as LocaleKey));
  // Only gate on "no project selected" when the initialize path is NOT available: with zero
  // projects and an owner that can `initialize`, the parent renders this same component for
  // the Start-setup flow, and this early return must not block its own initialize form.
  const canInitialize = state.owner?.capabilities.includes("initialize") === true;
  if (!state.selected && !(state.view === "projects" && canInitialize)) {
    return <section><h2>{t("management")}</h2><p className="ensemble-banner">{t("chooseProjectFirst")}</p></section>;
  }
  return <section><h2>{t("management")}</h2>{state.selected && <details><summary>{t("chooseLocation")}</summary><form className="ensemble-form" onSubmit={event => { event.preventDefault(); if (locationKind === "replica") { if (replicaWorld === undefined || destinationKey === "") return; void controller.choose(locationKind, { world: replicaWorld, destinationKey }); return; } if (locationWorldSeam?.available === true) void controller.choose(locationKind, { world: locationWorldSeam.world, path: locationPath }); }}><label>{t("locationPurposeLabel")}<select value={locationKind} onChange={event => setLocationKind(event.target.value)}>{["source", "destination", "backup", "replica"].map(kind => <option key={kind} value={kind}>{kind}</option>)}</select></label>
        {locationKind === "replica"
          ? <><label>{t("world")}{replicaWorld !== undefined
              ? <code data-location-world={replicaWorld}>{replicaWorld}</code>
              : <p className="ensemble-banner" role="alert">{t("replicaWorldUnavailable")}</p>}</label>
            <label>{t("destinationKey")}{state.destinationsState === undefined
              ? <p className="ensemble-muted">{t("loading")}</p>
              : state.destinationsState === "unconfigured"
                ? <p className="ensemble-banner" role="status">{t("noDestinations")}</p>
                : <select required name="destination_select" value={destinationKey} onChange={event => setDestinationKey(event.target.value)}><option value="">—</option>{(state.destinations ?? []).map(destination => <option key={destination.key} value={destination.key}>{destination.key} · {destination.identity}</option>)}</select>}
            <button type="button" disabled={!state.connected || state.destinationsState === undefined} onClick={() => { void controller.readDestinations(); }}>{t("refresh")}</button></label>
            {destinationKey !== "" && (() => { const chosen = (state.destinations ?? []).find(item => item.key === destinationKey); return chosen === undefined ? null : <p className="ensemble-muted">{t("remoteIdentity")}: <code>{chosen.identity}</code></p>; })()}
            {state.destinationsState === "available" && (state.destinations ?? []).length === 0 && <p className="ensemble-banner" role="status">{t("noDestinations")}</p>}</>
          : <><label>{t("world")}{locationWorldSeam?.available === true
              ? <code data-location-world={locationWorldSeam.world}>{locationWorldSeam.world}</code>
              : <p className="ensemble-banner" role="alert">{locationWorldSeam?.reason ?? t("denied")}</p>}</label>
            <label>{t("locationPath")}<input required value={locationPath} onChange={event => setLocationPath(event.target.value)} /></label></>}
        <button disabled={!state.connected || (locationKind === "replica" ? (replicaWorld === undefined || destinationKey === "") : locationWorldSeam?.available !== true)}>{t("chooseLocation")}</button></form>{state.location && <Value value={state.location} t={t} />}</details>}{state.selected && <details><summary>{t("approve")}</summary><form className="ensemble-form" onSubmit={event => { event.preventDefault(); void controller.approve({ action: approvalAction, target_digest: approvalDigest, statement: approvalStatement, expires_after_ms: approvalDuration }); }}><label>{t("approvalLabel")}<select value={approvalAction} onChange={event => setApprovalAction(event.target.value)}>{["commit_import", "upgrade", "activate_restore", "relocate", "gc", "purge", "stopped-primary"].map(action => <option key={action} value={action}>{label(action, t)}</option>)}</select></label><label>{t("approvalTarget")}<input required value={approvalDigest} onChange={event => setApprovalDigest(event.target.value)} /></label><label>{t("approvalStatement")}<textarea required value={approvalStatement} onChange={event => setApprovalStatement(event.target.value)} /></label><label>{t("approvalDuration")}<input type="number" required min={1000} max={600000} value={approvalDuration} onChange={event => setApprovalDuration(Number(event.target.value))} /></label><button disabled={!state.connected || !state.watching}>{t("approve")}</button></form>{state.approval && <Value value={state.approval} t={t} />}</details>}<details><summary>{t("grantInventory")}</summary><p className="ensemble-muted">{t("grantInventoryHint")}</p><button type="button" disabled={!controller.canManage("diagnose")} onClick={() => { void controller.grants(); }}>{state.grants === undefined ? t("loadGrants") : t("refresh")}</button>
    {state.grants === undefined ? <p className="ensemble-muted">{t("loading")}</p> : state.grants.length === 0 ? <p>{t("noGrants")}</p> : <ul>{state.grants.map(grant => <li key={String(grant.grant_id)}>{String(grant.grant_id).slice(0, 8)} · {t("subject")}: {subjectLabel(grant.subject as Json | undefined, t)} · {t("rights")}: {Array.isArray(grant.rights) ? grant.rights.join(", ") : ""} · {t("scope")}: {String(grant.scope)} {grant.revoked === true ? `· ${t("revoked")}` : ""} <button type="button" onClick={() => { setAction("revoke"); setValues({ ...values, grant_id: String(grant.grant_id) }); controller.cancelPreview(); }}>{t("revokeThisGrant")}</button></li>)}</ul>}</details>
  <form className="ensemble-form" onSubmit={event => { event.preventDefault(); try { controller.prepare(selectedAction, formPayload(selectedAction, effectiveWithHead as Record<string, string>)); setInvalid([]); } catch (error) { setInvalid([(error as Error).message]); } }}>
    <label>{t("action")}<select name="action" value={selectedAction} onChange={event => { setAction(event.target.value as ManagementAction); setValues({}); setInvalid([]); controller.cancelPreview(); }}>
      {actions.map(item => <option value={item} key={item}>{t(item)}</option>)}
    </select></label>
    <fieldset disabled={!controller.canManage(selectedAction)} className="ensemble-form">{(management[selectedAction] as readonly FormField[]).map(field => {
      const set = (name: string, value: string): void => { setValues({ ...values, [name]: value }); controller.cancelPreview(); };
      const canonical = effective[field.name] ?? "";
      // Initialize's three protocol-shaped fields get a real, structured editor first; the
      // raw JSON textarea stays behind "Advanced" so the frozen gate anchors keep existing
      // and the advanced path can never disagree with the structured one (same `values` key).
      if (selectedAction === "initialize" && field.name === "source_descriptor") {
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          <fieldset className="ensemble-form">
            <label>{t("world")}{worldSeam.available
              ? <code data-source-world={worldSeam.sourceWorld}>{worldSeam.sourceWorld}</code>
              : <p className="ensemble-banner" role="alert">{worldSeam.reason}</p>}</label>
            {!workspaces.available ? <p className="ensemble-banner">{t("workspaceUnavailable")}</p>
              : workspaces.choices.length === 0 ? <p className="ensemble-banner">{t("noWorkspace")}</p>
              : <label>{t("workspace")}<select name="workspace_select" value={String(source.nativeWorkspaceRef ?? "")} onChange={event => { const choice = workspaces.choices.find(item => item.workspace_id === event.target.value); if (choice) chooseWorkspace(choice); }}><option value="">—</option>{workspaces.choices.map(choice => <option key={choice.workspace_id} value={choice.workspace_id}>{choice.title} · {choice.path}</option>)}</select></label>}
            {typeof source.canonicalAddress === "string" && <p className="ensemble-muted">{t("canonicalAddress")}: <code>{String(source.canonicalAddress)}</code> · {t("workspaceRef")}: <code>{String(source.nativeWorkspaceRef ?? "")}</code></p>}
          </fieldset>
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (selectedAction === "initialize" && field.name === "initial_grants") {
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          <OwnerReadGrant owner={state.owner?.current_owner} value={effective[field.name]} onChange={value => set(field.name, value)} t={t} />
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (selectedAction === "initialize" && field.name === "limits") {
        return <label key={field.name}>{t("limitsSummary")}{!field.optional ? ` · ${t("required")}` : ""}
          <LimitsEditor value={canonical} onChange={value => set(field.name, value)} t={t} />
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (field.name === "source_descriptor") {
        // Bind/rebind and other source-descriptor actions: structured world + Workspace picker + advanced.
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          <fieldset className="ensemble-form">{([["worldIdentity", "world"]] as const).map(([key, labelKey]) => <label key={key}>{t(labelKey)}<input required value={String(source[key] ?? "")} onChange={event => { setValues({ ...values, source_descriptor: JSON.stringify({ ...source, [key]: event.target.value }) }); controller.cancelPreview(); }} /></label>)}
            {!workspaces.available ? <p className="ensemble-banner">{t("workspaceUnavailable")}</p>
              : workspaces.choices.length === 0 ? <p className="ensemble-banner">{t("noWorkspace")}</p>
              : <label>{t("workspace")}<select name="workspace_select" value={String(source.nativeWorkspaceRef ?? "")} onChange={event => { const choice = workspaces.choices.find(item => item.workspace_id === event.target.value); if (choice) chooseWorkspace(choice); }}><option value="">—</option>{workspaces.choices.map(choice => <option key={choice.workspace_id} value={choice.workspace_id}>{choice.title} · {choice.path}</option>)}</select></label>}
          </fieldset>
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if ((selectedAction === "restore" || selectedAction === "plan_maintenance") && field.name === "backup_handle") {
        // `kind=backup` capabilities, shared by restore and plan_maintenance. These point at a
        // backup manifest directory. Never reuse destination/source handles, never a raw UUID.
        const handles = state.owner?.backup_handles ?? [];
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          {state.owner?.backup_handles === undefined
            ? <p className="ensemble-banner" role="status">{t("backupHandlesUnavailable")}</p>
            : handles.length === 0
              ? <p className="ensemble-banner" role="status">{state.owner?.backup_handles_reason ?? t("backupHandlesEmpty")}</p>
              : <select required={!field.optional} name={field.name} value={effective[field.name] ?? ""} onChange={event => set(field.name, event.target.value)}><option value="">—</option>{handles.map(handle => <option key={handle} value={handle}>{handle}</option>)}</select>}
          <button type="button" disabled={!state.connected || state.owner?.backup_handles === undefined} onClick={() => { void controller.refreshProjects(); }}>{t("refresh")}</button>
        </label>;
      }
      if ((selectedAction === "push_replica" || selectedAction === "fetch_replica") && field.name === "replica_id") {
        // Trusted configured-replica list, filtered to the *current project* only — the owner
        // projection aggregates across projects, and (project_id, id) is the real key.
        const replicas = (state.owner?.replicas ?? []).filter(r => r.project_id === state.selected?.project_id);
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          {state.owner?.replicas === undefined
            ? <p className="ensemble-banner" role="status">{t("replicasUnavailable")}</p>
            : replicas.length === 0
              ? <p className="ensemble-banner" role="status">{(state.owner?.replicas ?? []).length === 0 ? (state.owner?.replicas_reason ?? t("configureReplicaFirst")) : t("noReplicaForProject")}</p>
              : <select required={!field.optional} name={field.name} value={effective[field.name] ?? ""} onChange={event => set(field.name, event.target.value)}>
                  <option value="">—</option>
                  {replicas.map(replica => <option key={replica.id} value={replica.id}>{replica.label ?? replica.id} · {replica.state}</option>)}
                </select>}
          {replicas.length > 0 && (() => {
            const chosen = replicas.find(r => r.id === effective[field.name]);
            return chosen === undefined ? null : <p className="ensemble-muted">{t("snapshot")}: <code>{chosen.last_local_revision ?? "—"}</code>{chosen.expected_revision !== undefined && <> · {t("remoteRevision")}: <code>{chosen.expected_revision}</code></>}</p>;
          })()}
        </label>;
      }
      if (selectedAction === "push_replica" && field.name === "local_revision") {
        // Read-only: the value is the trusted current snapshot revision. No AdvancedJson here —
        // an editable textarea with the same `name` would let a stale `values` entry override
        // the trusted head. The only source is `state.selected.read_revision`.
        const head = state.selected?.read_revision;
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          {head !== undefined
            ? <input readOnly name={field.name} value={head} />
            : <p className="ensemble-banner" role="status">{t("noSnapshotForPush")}</p>}
          <span className="ensemble-field-hint">{t("localRevisionHint")}</span>
        </label>;
      }
      if (selectedAction === "configure_replica" && field.name === "destination_handle") {
        // The only legal destination handle is a chosen replica capability, exposed by the
        // Host as `replica_handles` (network or file). Never reuse the `destination_handles`
        // list (kind=destination) — the Host would refuse it with not_found.
        const caps = state.owner?.replica_handles ?? [];
        const fresh = (c: { expires_at?: number }) => c.expires_at === undefined || Number(c.expires_at) > Date.now();
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          {state.owner?.replica_handles === undefined
            ? <p className="ensemble-banner" role="status">{t("replicaHandlesUnavailable")}</p>
            : caps.length === 0
              ? <p className="ensemble-banner" role="status">{state.owner?.replica_handles_reason ?? t("replicaHandlesEmpty")}</p>
              : <select required name={field.name} value={effective[field.name] ?? ""} onChange={event => set(field.name, event.target.value)}>
                  <option value="">—</option>
                  {caps.map(cap => <option key={cap.handle} value={cap.handle} disabled={!fresh(cap)}>{cap.label} · {cap.identity} · {cap.target === "network" ? t("replicaNetwork") : t("replicaFile")}{fresh(cap) ? "" : ` · ${t("handleExpired")}`}</option>)}
                </select>}
          <button type="button" disabled={!state.connected || state.owner?.replica_handles === undefined} onClick={() => { void controller.readDestinations(); }}>{t("refresh")}</button>
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (selectedAction === "configure_replica" && field.name === "credential_handle") {
        // Both file and network replicas submit the literal "none": file requires it (engine
        // hard-check); network does not read it (credential comes from deployment config).
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          <code className="ensemble-muted">none</code>
          <span className="ensemble-field-hint">{t("credentialNetworkHint")}</span>
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (selectedAction === "configure_replica" && field.name === "expected_remote_identity") {
        // Derived from the selected replica capability's own identity — never the purpose
        // dropdown, never archiveWorld for network.
        const chosen = (state.owner?.replica_handles ?? []).find(c => c.handle === effective[field.name] || c.handle === effective.destination_handle);
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          {chosen !== undefined
            ? <code>{chosen.identity}</code>
            : <p className="ensemble-banner" role="status">{t("replicaIdentityUnavailable")}</p>}
          <span className="ensemble-field-hint">{t("remoteIdentityNetworkHint")}</span>
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (selectedAction === "export" && field.name === "selection") {
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          <SelectionEditor value={canonical} onChange={value => set(field.name, value)} t={t} />
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (selectedAction === "revoke" && field.name === "grant_id") {
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          {state.grants === undefined ? <p className="ensemble-muted">{t("loading")}</p>
            : state.grants.length === 0 ? <p>{t("noGrants")}</p>
            : <select name={field.name} required value={effective[field.name] ?? ""} onChange={event => set(field.name, event.target.value)}>
                <option value="">—</option>
                {state.grants.map(grant => <option key={String(grant.grant_id)} value={String(grant.grant_id)}>{String(grant.grant_id).slice(0, 8)} · {Array.isArray(grant.rights) ? grant.rights.join(", ") : ""} · {String(grant.scope)} · {t("subject")}: {subjectLabel(grant.subject as Json | undefined, t)}</option>)}
              </select>}
          {effective[field.name] !== undefined && effective[field.name] !== "" && (() => {
            const row = (state.grants ?? []).find(grant => String(grant.grant_id) === effective[field.name]);
            return row === undefined ? null : <p className="ensemble-muted">{t("subject")}: <code>{subjectLabel(row.subject as Json | undefined, t)}</code> · {t("grantIds")}: <code>{String(row.grant_id).slice(0, 8)}</code> · {t("rights")}: {Array.isArray(row.rights) ? row.rights.join(", ") : ""} · {t("scope")}: {String(row.scope)}</p>;
          })()}
        </label>;
      }
      if (selectedAction === "grant" && field.name === "subject") {
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          <SubjectEditor owner={state.owner} value={canonical} onChange={value => set(field.name, value)} t={t} />
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (selectedAction === "grant" && field.name === "rights") {
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          <RightsEditor value={canonical} onChange={value => set(field.name, value)} t={t} legend={t("rightsLegend")} hint={t("rightsHint")} />
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (selectedAction === "grant" && field.name === "delegable_rights") {
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          <RightsEditor value={canonical} onChange={value => set(field.name, value)} t={t} legend={t("delegableRightsLegend")} hint={t("delegableRightsHint")} />
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      if (selectedAction === "grant" && field.name === "scope") {
        return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
          <ScopeEditor value={canonical} onChange={value => set(field.name, value)} t={t} />
          <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} />
        </label>;
      }
      return <label key={field.name}>{t(field.label)}{!field.optional ? ` · ${t("required")}` : ""}
        {handles(field.name) ? <select required={!field.optional} value={effective[field.name] ?? ""} onChange={event => set(field.name, event.target.value)}><option value="">—</option>{handles(field.name)!.map(handle => <option key={handle} value={handle}>{handle}</option>)}</select> : field.format === "json" ? <AdvancedJson name={field.name} value={canonical} onChange={value => set(field.name, value)} t={t} /> : <input name={field.name} type={field.format === "number" ? "number" : "text"} required={!field.optional} value={effective[field.name] ?? ""} onChange={event => set(field.name, event.target.value)} />}
        {(action === "restore" && field.name === "backup_handle" && !(state.location?.kind === "backup" && typeof state.location.expires_at === "number" && Number(state.location.expires_at) > Date.now())) && <span className="ensemble-field-hint">{t("reselectBackupLocation")}</span>}
        {(action === "backup" && field.name === "destination_handle" && !(state.location?.kind === "destination" && typeof state.location.expires_at === "number" && Number(state.location.expires_at) > Date.now())) && <span className="ensemble-field-hint">{t("reselectDestinationLocation")}</span>}
      </label>;
    })}<button type="submit">{t("prepare")}</button></fieldset>
    {!controller.canManage(selectedAction) && <p>{t("forbidden")}</p>}{invalid.length > 0 && <p role="alert">{t("invalidFields")}{invalid.length === 1 && invalid[0] !== "" ? ` · ${invalidLabel(invalid[0], t)}` : ""}</p>}
  </form>{state.preview && <section className="ensemble-card" aria-label={t("prepare")}><h3>{summary?.title ?? t("prepare")}</h3>{summary !== undefined && <><p>{t("impact")}</p><dl>{summary.lines.map((line, i) => <div className="ensemble-meta" key={i}><dt>{line.label}</dt><dd>{line.code === true ? <code>{line.value}</code> : line.value}</dd></div>)}</dl></>}<details><summary>{t("advancedJson")}</summary><Value value={state.preview.request} t={t} /></details><div className="ensemble-toolbar"><button type="button" disabled={state.submitting} onClick={() => { setPendingSubmit(state.preview !== undefined && state.selected !== undefined ? { request: state.preview.request, project_id: state.selected.project_id, action: String(state.preview.request.action ?? "") } : undefined); void controller.submit(); }}>{t("confirm")}</button><button type="button" onClick={() => controller.cancelPreview()}>{t("cancel")}</button></div></section>}
  {state.result && (() => {
    const oc = outcome(state);
    const title = (key: string): string => t(key as LocaleKey) || key;
    const card = (heading: string, rows: readonly { label: string; value: ReactNode; code?: boolean }[]): ReactNode => (
      <section className="ensemble-card" role="status"><h3>{heading}</h3><dl>{rows.map((row, i) => <div className="ensemble-meta" key={i}><dt>{row.label}</dt><dd>{row.code === true ? <code>{row.value}</code> : row.value}</dd></div>)}</dl><details><summary>{t("detail")}</summary><Value value={state.result} t={t} /></details></section>
    );
    switch (oc?.kind) {
      case "backup": return card(`${title("backup")} · ${t("saved")}`, [
        { label: t("digest"), value: oc.manifest.bundle.digest, code: true },
        { label: t("bytes"), value: String(oc.manifest.bundle.bytes) },
        { label: t("snapshot"), value: oc.manifest.identity.head, code: true },
        { label: t("completeness"), value: oc.manifest.completeness },
      ]);
      case "restore": return card(`${title("restore")} · ${t("saved")}`, [
        { label: t("candidate"), value: oc.candidate.id, code: true },
        { label: t("digest"), value: oc.candidate.backupDigest, code: true },
        { label: t("snapshot"), value: oc.candidate.identity.head, code: true },
        { label: t("readOnly"), value: String(oc.candidate.readOnly) },
      ]);
      case "export": return card(`${title("export")} · ${t("saved")}`, [
        { label: t("snapshot"), value: oc.summary.revision, code: true },
        { label: t("files"), value: String(oc.summary.files) },
        { label: t("digest"), value: oc.summary.digest, code: true },
        { label: t("completeness"), value: oc.summary.completeness },
      ]);
      case "inventory": return card(`${title("inventory_import")} · ${t("preview")}`, [
        { label: t("identifier"), value: oc.inventory.id, code: true },
        { label: t("digest"), value: oc.inventory.digest, code: true },
        { label: t("entries"), value: String(oc.inventory.entries.length) },
        { label: t("totalBytes"), value: String(oc.inventory.totalBytes) },
        { label: t("completeness"), value: oc.inventory.completeness },
        ...(oc.inventory.exceptions.length > 0 ? [{ label: t("exceptions"), value: oc.inventory.exceptions.join(", ") }] : []),
        ...(oc.inventory.mappingProposals.length > 0 ? [{ label: t("mappingProposals"), value: oc.inventory.mappingProposals.join(", ") }] : []),
      ]);
      case "diagnosis": return card(`${title("diagnose")} · ${t("saved")}`, [
        { label: t("archiveId"), value: oc.diagnosis.archiveId },
        { label: t("snapshot"), value: oc.diagnosis.revision, code: true },
        { label: t("format"), value: oc.diagnosis.format },
        { label: t("renderer"), value: oc.diagnosis.renderer },
        { label: t("paused"), value: String(oc.diagnosis.paused) },
        { label: t("authorizationEpoch"), value: String(oc.diagnosis.authorizationEpoch) },
        { label: t("bindings"), value: String(oc.diagnosis.bindings) },
        { label: t("grantCount"), value: String(oc.diagnosis.grants) },
        { label: t("objectCount"), value: String(oc.diagnosis.objects) },
        { label: t("grantIds"), value: String(oc.diagnosis.grantIds.length) },
      ]);
      case "plan": return card(`${title("plan_maintenance")} · ${t("preview")}`, [
        { label: t("kind"), value: oc.plan.kind },
        { label: t("archiveId"), value: oc.plan.archiveId },
        { label: t("snapshot"), value: oc.plan.revision, code: true },
        { label: t("backupDigest"), value: oc.plan.backupDigest, code: true },
        { label: t("digest"), value: oc.plan.digest, code: true },
        { label: t("affectedArtifacts"), value: String(oc.plan.affectedArtifacts.length) },
        { label: t("retainedArtifacts"), value: String(oc.plan.retainedArtifacts.length) },
        { label: t("knownReplicas"), value: String(oc.plan.knownReplicas.length) },
      ]);
      case "replica": return card(`${title("configure_replica")} · ${t("saved")}`, [
        { label: t("identifier"), value: oc.replica.id },
        { label: t("archiveId"), value: oc.replica.archiveId },
        { label: t("expectedIdentity"), value: oc.replica.expectedIdentity },
        { label: t("expectedRevision"), value: oc.replica.expectedRevision ?? "—" },
        { label: t("replicaState"), value: oc.replica.state },
      ]);
      case "push": return card(`${title("push_replica")} · ${t("saved")}`, [
        { label: t("pushedRevision"), value: oc.pushedRevision, code: true },
      ]);
      case "fetch": return card(`${title("fetch_replica")} · ${t("saved")}`, [
        { label: t("candidate"), value: oc.candidateId, code: true },
        { label: t("head"), value: oc.head, code: true },
      ]);
      case "committed": {
        // Show the grant summary only for the exact outcome the same submit produced,
        // using the atomically-bound pair. No epoch comparison: grant advances epoch.
        const grantSummary = isCurrent(boundSubmit, oc) && boundSubmit.action === "grant"
          ? commitSummary(boundSubmit.request, key => t(key as LocaleKey))
          : undefined;
        return card(`${t("saved")}`, [
          ...(grantSummary !== undefined ? grantSummary.lines.map(line => ({ label: line.label, value: line.value, code: line.code })) : []),
          { label: t("revision"), value: oc.revision, code: true },
        ]);
      }
      default: return <section className="ensemble-card" role="status"><h3>{t("saved")}</h3><Value value={state.result} t={t} /></section>;
    }
  })()}
  </section>;
}
/** Build the `lessons` query from the form inputs. `task_context` is always present with
 *  all three fields, because the backend treats an empty context as "unknown applicability"
 *  — never omitted, never a fabricated match. */
export function lessonQuery(input: { task: string; search: string; domain: string; status: string }): Extract<Query, { kind: "lessons" }> {
  const task_types = input.task.split(",").map(x => x.trim()).filter(Boolean);
  return {
    kind: "lessons",
    task_context: { task_types, interface_versions: [], required_capabilities: [] },
    status: input.status as "supported" | "proposed" | "contested" | "retired",
    ...(input.search ? { text: input.search } : {}),
    ...(input.domain ? { domain_id: input.domain } : {}),
  };
}

function QueryView({ controller, state, t }: { controller: WorkspaceActions; state: Snapshot; t: Translate }): ReactNode {
  const [domain, setDomain] = useState(""); const [task, setTask] = useState(""); const [search, setSearch] = useState("");
  const [status, setStatus] = useState("supported"); const [drafts, setDrafts] = useState(false);
  const [objectId, setObjectId] = useState(""); const [invocationId, setInvocationId] = useState("");
  const read = (query: Query): void => { void controller.read(query); };
  useEffect(() => {
    if (!state.selected) return;
    if (state.view === "work") read({ kind: "list", object_kind: "invocation" });
    if (state.view === "materials") read({ kind: "list", object_kind: "artifact" });
    if (state.view === "reading") read({ kind: "list", object_kind: "domain" });
    // History is list-driven: load the artifacts a user most likely wants a history for,
    // and let them click one. The manual id form stays behind "Advanced" for exact lookups.
    if (state.view === "history") read({ kind: "list", object_kind: "artifact" });
  }, [state.selected?.project_id, state.view]);
  const open = (item: Fields): void => {
    const id = text(item.id) ?? text(item.object_id) ?? text(item.invocation_id);
    if (!id) return;
    // In History view, opening an artifact means "show this object's committed history",
    // not "show its current content" — the two are different reads and must not be swapped.
    if (state.view === "history") { read({ kind: "history", object_id: id, revision: state.page!.read_revision }); return; }
    if (item.kind === "invocation" || state.query?.kind === "list" && state.query.object_kind === "invocation") { setInvocationId(id); read({ kind: "checkpoint", invocation_id: id, revision: state.page!.read_revision }); }
    else if (item.kind === "domain" || state.query?.kind === "list" && state.query.object_kind === "domain") { setDomain(id); read({ kind: "reading", domain_id: id, include_drafts: drafts, revision: state.page!.read_revision }); }
    else { setObjectId(id); read({ kind: "object", object_id: id, revision: state.page!.read_revision, ...(typeof item.object_revision === "number" ? { object_revision: item.object_revision } : {}), content_mode: "text" }); }
  };
  return <section><p className="ensemble-muted">{t("readOnly")}</p>
    {state.view === "work" && <div className="ensemble-toolbar">{(["invocation", "attempt", "contribution", "check"] as const).map(kind => <button type="button" key={kind} onClick={() => read({ kind: "list", object_kind: kind, ...(invocationId && kind !== "invocation" ? { invocation_id: invocationId } : {}) })}>{t(kind === "invocation" ? "work" : kind === "attempt" ? "attempts" : kind === "check" ? "checks" : "contributions")}</button>)}</div>}
    {state.view === "reading" && <form className="ensemble-toolbar" onSubmit={event => { event.preventDefault(); read({ kind: "reading", domain_id: domain, include_drafts: drafts }); }}><label>{t("domain")}<input required value={domain} onChange={event => setDomain(event.target.value)} /></label><label className="ensemble-checkbox"><input type="checkbox" checked={drafts} onChange={event => setDrafts(event.target.checked)} />{t("drafts")}</label><button>{t("query")}</button></form>}
    {state.view === "lessons" && <form className="ensemble-toolbar" onSubmit={event => { event.preventDefault(); read(lessonQuery({ task, search, domain, status })); }}><label>{t("taskContext")}<input value={task} placeholder={t("taskContextHint")} onChange={event => setTask(event.target.value)} /></label><label>{t("domain")}<input value={domain} onChange={event => setDomain(event.target.value)} /></label><label>{t("search")}<input value={search} onChange={event => setSearch(event.target.value)} /></label><label>{t("status")}<select value={status} onChange={event => setStatus(event.target.value)}>{(["supported", "proposed", "contested", "retired"] as const).map(item => <option key={item} value={item}>{t(item)}</option>)}</select></label><button>{t("query")}</button><p className="ensemble-muted">{t("lessonBrowseHint")}</p></form>}
    {state.view === "history" && <p className="ensemble-muted">{t("pickObjectForHistory")}</p>}
    {state.view === "materials" && <details className="ensemble-advanced"><summary>{t("advancedJson")}</summary><form className="ensemble-toolbar" onSubmit={event => { event.preventDefault(); read({ kind: "artifact", object_id: objectId, content_mode: "text" }); }}><label>{t("objectId")}<input required value={objectId} onChange={event => setObjectId(event.target.value)} /></label><button>{t("query")}</button></form></details>}
    {state.loading && <p role="status">{t("loading")}</p>}
    {state.page && <><p className="ensemble-muted"><span>{t("snapshot")}: </span><code>{state.page.read_revision}</code> · {t(state.page.completeness === "partial" ? "partial" : "complete")}</p>{state.page.completeness === "partial" && <p className="ensemble-banner">{state.page.reason ?? t("partial")}</p>}
      {state.page.items.length ? <><Rows items={state.page.items.filter(item => typeof item.text !== "string" && typeof item.base64 !== "string")} t={t} open={open} back={state.view === "history" && state.query?.kind === "history" ? () => read({ kind: "list", object_kind: "artifact" }) : undefined} />{state.page.items.filter(item => typeof item.text === "string" || typeof item.base64 === "string").map((item, i) => <Content key={`${state.page!.read_revision}:${String(state.query && "object_id" in state.query ? state.query.object_id : i)}`} value={item} t={t} onMode={state.query && (state.query.kind === "artifact" || state.query.kind === "object") ? mode => { if (state.query && (state.query.kind === "artifact" || state.query.kind === "object")) { const { cursor: _cursor, ...base } = state.query; read({ ...base, revision: state.page!.read_revision, content_mode: mode }); } } : undefined} />)}</> : state.page.content === undefined && <p>{t("empty")}</p>}
      {state.page.content !== undefined && (typeof state.page.content === "string" || record(state.page.content) && ("text" in state.page.content || "bytes" in state.page.content || "base64" in state.page.content) ? <Content key={`${state.page.read_revision}:${String(state.query && "object_id" in state.query ? state.query.object_id : "")}`} value={state.page.content} t={t} /> : <section className="ensemble-card"><Value value={state.page.content} t={t} /></section>)}
      {state.page.next_cursor && <button type="button" disabled={state.loading} onClick={() => { if (state.query) void controller.read(state.query, true); }}>{t("more")}</button>}
    </>}
  </section>;
}
/**
 * The native keyed main slot supplies localization; the controller owns all wire-derived
 * state.
 *
 * The Workspace picker reads the native registry through the slot's own `useWorkspaces`
 * hook rather than from a value captured in the slot's `inject()` thunk. That thunk is
 * evaluated once per registration, so a registry created *after* the panel mounted (the
 * fresh-Host journey: create a Workspace, then come back to initialize) would never
 * re-render the picker. `useWorkspaces` is the runtime's subscription hook over the same
 * observable the shipped sidebar uses, so an arrival, list change or removal re-renders
 * this panel exactly as it re-renders theirs.
 */
export function Workspace({ controller, useWorkspace, t, workspaces }: Pick<WorkspaceProps, "controller" | "useWorkspace" | "t"> & { workspaces: WorkspaceInjected["workspaces"] }): ReactNode {
  const state = useWorkspace((snapshot: Snapshot) => snapshot);
  // The registry rows the seam last published, or the inject-time value when it has not
  // reported yet. Reading live state (rather than the one-shot slot prop) is what makes a
  // Workspace created after this panel mounted appear here without a reload.
  const live = state.workspaces ?? workspaces;
  // The Client's own state, published as data attributes on the root.
  //
  // The owner form is disabled unless the controller considers a management action
  // possible, and from the outside that is indistinguishable from "the button does
  // nothing". These attributes are the same facts the component already uses, so a
  // reader (or an acceptance gate) can tell *why* without instrumenting the bundle.
  const stateAttributes = {
    "data-connection": state.connected ? "connected" : "disconnected",
    "data-status": state.status,
    "data-watching": state.watching ? "yes" : "no",
    "data-selected": state.selected?.project_id ?? "",
    "data-epoch": state.selected?.authorization_epoch ?? "",
    "data-view": state.view,
  };
  // The archive's `title` is the native Workspace ref (an opaque id) it was bound from. The
  // registry holds the human title for that exact id, so resolving it is a trusted join — if
  // the id is not present we fall back to the raw title rather than inventing a name.
  const titleOf = (project: ProjectCard): string => {
    const choice = live.choices.find((candidate: WorkspaceChoice) => candidate.workspace_id === project.title);
    return choice?.title ?? project.title;
  };
  return <main className="ensemble-workspace" aria-label={t("title")} {...stateAttributes}><style>{styles}</style><header><div><h1>{t("title")}</h1><p className="ensemble-muted">{t("subtitle")}</p></div><div className="ensemble-toolbar"><label>{t("project")}<select value={state.selected?.project_id ?? ""} disabled={!state.connected} onChange={event => controller.select(event.target.value)}><option value="">{t("chooseProject")}</option>{state.projects.map((project: ProjectCard) => <option key={project.project_id} value={project.project_id}>{titleOf(project)}</option>)}</select></label><button type="button" disabled={!state.connected} onClick={() => { void controller.refreshProjects(); }}>{t("refresh")}</button></div></header>
    <nav className="ensemble-tabs" aria-label={t("title")}>{views.map(view => <button type="button" key={view} aria-current={view === state.view ? "page" : undefined} onClick={() => controller.navigate(view)}>{t(view)}</button>)}</nav>
    {!state.connected && <p className="ensemble-banner" role="status">{t("disconnected")}</p>}{state.status === "denied" && <p className="ensemble-banner" role="alert">{t("denied")}</p>}{state.status === "loading" && <p role="status">{t("loading")}</p>}{state.status === "ready" && !state.projects.length && <section className="ensemble-card"><h2>{t("startHere")}</h2><p>{t("startHereHint")}</p><p className="ensemble-muted">{t("emptyProjects")}</p><button type="button" onClick={() => controller.navigate("projects")}>{t("goToSetup")} →</button></section>}
    {state.error && <section role="alert" className="ensemble-banner"><strong>{state.error.code}</strong><p>{state.error.message}</p>{["revision_conflict", "object_changed", "preview_expired"].includes(state.error.code) && <p>{t("conflict")}</p>}</section>}
    {state.uncertain_operation && <section className="ensemble-banner" role="status" data-recovery={state.recovery ?? "awaiting"}><p>{t("uncertain")}</p><code>{state.uncertain_operation}</code><button type="button" disabled={!state.connected || state.recovery === "revalidating"} onClick={() => { void controller.receipt(); }}>{t("receipt")}</button>{state.recoveryError && <p className="ensemble-muted">{state.recoveryError.message}</p>}</section>}
    {!state.selected && state.owner && state.view === "projects" && <Management key="initialize" controller={controller} state={state} t={t} workspaces={live} />}
    {state.owner && state.view === "maintenance" && <EnvironmentPane actions={controller} state={state} t={t} />}
    {state.selected && <><div className="ensemble-toolbar"><span title={t("epochHint")}>{t("permissionEpochLabel")}: {state.selected.authorization_epoch}</span><span>{t("snapshotLabel")}: <code>{state.selected.read_revision}</code></span>{state.selected.paused && <span className="ensemble-badge">{t("paused")}</span>}<button type="button" onClick={() => { void controller.refreshView(); }}>{t("refreshView")}</button></div>{state.newer_revision && <p className="ensemble-banner">{t("newRevision")}</p>}
      {state.view === "projects" || state.view === "maintenance" ? <Management key={`${state.selected.project_id}:${state.view}`} controller={controller} state={state} t={t} workspaces={live} /> : <QueryView key={state.selected.project_id} controller={controller} state={state} t={t} />}
    </>}
  </main>;
}
export function EnsembleIcon(): ReactNode { return <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3 4h6v6H3zm8 0h6v6h-6zM3 12h6v4H3zm8 0h6v4h-6z" stroke="currentColor" strokeWidth="1.5" /></svg>; }
