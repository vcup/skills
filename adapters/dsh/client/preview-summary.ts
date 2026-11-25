/**
 * Human-readable commit summaries for the owner preview.
 *
 * The "Review changes" panel must tell the operator what a commit will actually do, not
 * just echo the wire request. This module turns the **frozen preview request** into a short
 * per-action summary. Two invariants it exists to protect:
 *
 * 1. **Frozen, not edited.** It reads `request.payload` — the exact object `controller.prepare`
 *    stored and `submit()` will send — never the form's live `values`. The summary can
 *    therefore never show action A while committing action B.
 * 2. **Honest fallback.** When a field has no trusted human label, it is shown as its
 *    stable technical value or omitted, never paraphrased into a claim about purpose or
 *    authority the request does not contain.
 *
 * This module has no React/DOM imports so it is testable without a Host, and the tests
 * assert it produces the *same* payload the summary describes (frozen-request consistency),
 * not a mirror of the label strings.
 */
import type { Fields, Json } from "./protocol.ts";

export interface SummaryLine { readonly label: string; readonly value: string; readonly code?: boolean; }
export interface CommitSummary { readonly title: string; readonly lines: readonly SummaryLine[]; readonly risk?: string; }

type Translate = (key: string) => string;

const label = (key: string, t: Translate): string => (key.includes("_") ? key.replaceAll("_", " ") : t(key));
const text = (value: unknown): string | undefined => typeof value === "string" && value !== "" ? value : undefined;
const humanTime = (value: unknown): string => (typeof value === "number" && Number.isSafeInteger(value) && value > 0) ? new Date(value).toLocaleString() : String(value ?? "");

function rights(value: unknown): string {
  if (!Array.isArray(value)) return "";
  // Each right is an exact member with no implication: "lead" does not include "read".
  return value.map(item => String(item)).join(", ");
}

function leadNote(d: Record<string, unknown>, t: Translate): string | undefined {
  const list = Array.isArray(d.rights) ? d.rights.map(x => String(x)) : [];
  return list.includes("lead") ? t("leadImplication") : undefined;
}

function subject(value: unknown): string {
  if (typeof value !== "object" || value === null) return String(value ?? "");
  const s = value as Record<string, unknown>;
  if (s.kind === "owner") return "owner (authenticated)";
  if (s.kind === "session") {
    const sessionId = text(s.sessionId) ?? "";
    const rootSessionId = text(s.rootSessionId) ?? "";
    const short = sessionId.slice(0, 6);
    const role = sessionId === rootSessionId ? "root session" : `sub-session of ${rootSessionId.slice(0, 6)}`;
    return `session ${short} · ${role}`.trim();
  }
  return JSON.stringify(value);
}

function grants(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value.map((grant) => {
    if (typeof grant !== "object" || grant === null) return String(grant);
    const g = grant as Record<string, unknown>;
    return `${subject(g.subject)} · ${rights(g.rights)} · scope ${JSON.stringify(g.scope)}`;
  }).join("; ");
}

function descriptor(value: unknown, t: Translate): string {
  if (typeof value !== "object" || value === null) return String(value ?? "");
  const d = value as Record<string, unknown>;
  const parts: string[] = [];
  if (text(d.worldIdentity)) parts.push(`${label("world", t)} ${d.worldIdentity}`);
  if (text(d.nativeWorkspaceRef)) parts.push(`${label("workspaceRef", t)} ${d.nativeWorkspaceRef}`);
  if (text(d.canonicalAddress)) parts.push(`${label("canonicalAddress", t)} ${d.canonicalAddress}`);
  return parts.join(" · ");
}

function limits(value: unknown, t: Translate): string {
  if (typeof value !== "object" || value === null) return "";
  const l = value as Record<string, unknown>;
  const keys = ["inline_input_bytes", "response_bytes", "artifact_bytes", "upload_chunk_bytes", "upload_total_bytes", "concurrent_uploads", "page_items"];
  return keys.map(key => `${label(key, t)} ${String(l[key] ?? "—")}`).join(" · ");
}

const summaryFor: Record<string, (payload: Json, t: Translate) => readonly SummaryLine[]> = {
  initialize: (p, t) => {
    const d = (p as Record<string, unknown>);
    return [
      { label: label("sourceDescriptor", t), value: descriptor(d.source_descriptor, t) },
      { label: label("grants", t), value: grants(d.initial_grants) || "—" },
      { label: label("limitsSummary", t), value: limits(d.limits, t) },
      { label: label("rootHandle", t), value: String(d.root_handle ?? "default") },
    ];
  },
  grant: (p, t) => {
    const d = p as Record<string, unknown>;
    const lines: SummaryLine[] = [
      { label: label("subject", t), value: subject(d.subject) },
      { label: label("rights", t), value: rights(d.rights) || "—" },
      { label: label("scope", t), value: JSON.stringify(d.scope ?? "") },
    ];
    if (d.expires_at !== undefined) lines.push({ label: label("expiresAt", t), value: humanTime(d.expires_at) });
    if (d.delegable_rights !== undefined) lines.push({ label: label("delegableRights", t), value: rights(d.delegable_rights) || "—" });
    if (text(d.reason)) lines.push({ label: label("reason", t), value: d.reason as string });
    const note = leadNote(d, t);
    if (note !== undefined) lines.push({ label: label("rights", t), value: note });
    return lines;
  },
  revoke: (p, t) => {
    const d = p as Record<string, unknown>;
    const lines: SummaryLine[] = [{ label: label("identifier", t), value: String(d.grant_id ?? "—"), code: true }];
    if (text(d.reason)) lines.push({ label: label("reason", t), value: d.reason as string });
    return lines;
  },
  pause: (p, t) => [{ label: label("reason", t), value: text((p as Record<string, unknown>).reason) ?? "—" }],
  resume: (p, t) => {
    const d = p as Record<string, unknown>;
    const lines: SummaryLine[] = [{ label: label("reason", t), value: text(d.reason) ?? "—" }];
    if (d.diagnostic_ref !== undefined) lines.push({ label: label("diagnostic", t), value: JSON.stringify(d.diagnostic_ref) });
    return lines;
  },
  takeover: (p, t) => {
    const d = p as Record<string, unknown>;
    const lines: SummaryLine[] = [
      { label: label("invocationId", t), value: String(d.invocation_id ?? "—"), code: true },
      { label: label("newLead", t), value: String(d.new_lead_session_id ?? "—"), code: true },
    ];
    if (text(d.reason)) lines.push({ label: label("reason", t), value: d.reason as string });
    return lines;
  },
  assign_reviewer: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("proposal", t), value: JSON.stringify(d.proposal_ref ?? "") },
      { label: label("reviewer", t), value: String(d.reviewer_session_id ?? "—"), code: true },
      { label: label("rights", t), value: rights(d.delegated_rights) || "—" },
    ];
  },
  inventory_import: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("sourceHandle", t), value: String(d.source_handle ?? "—") },
      { label: label("selection", t), value: JSON.stringify(d.selection ?? "") },
      { label: label("budget", t), value: String(d.budget ?? "—") },
    ];
  },
  commit_import: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("inventory", t), value: String(d.inventory_id ?? "—"), code: true },
      { label: label("exceptions", t), value: JSON.stringify(d.accepted_exceptions ?? "") },
      { label: label("approval", t), value: JSON.stringify(d.approval_ref ?? "") },
    ];
  },
  export: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("snapshot", t), value: String(d.revision ?? "—"), code: true },
      { label: label("selection", t), value: JSON.stringify(d.selection ?? "") },
      { label: label("destination", t), value: String(d.destination_handle ?? "—") },
      ...(d.overwrite_approval !== undefined ? [{ label: label("approval", t), value: JSON.stringify(d.overwrite_approval) }] : []),
    ];
  },
  backup: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("snapshot", t), value: String(d.revision ?? "—"), code: true },
      { label: label("destination", t), value: String(d.destination_handle ?? "—") },
    ];
  },
  restore: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("backupHandle", t), value: String(d.backup_handle ?? "—") },
      { label: label("mapping", t), value: JSON.stringify(d.mapping_evidence ?? "") },
    ];
  },
  relocate: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("destination", t), value: String(d.destination_handle ?? "—") },
      { label: label("stopEvidence", t), value: JSON.stringify(d.source_stop_evidence ?? "") },
      { label: label("mapping", t), value: JSON.stringify(d.mapping_evidence ?? "") },
      { label: label("sourceDescriptor", t), value: descriptor(d.source_descriptor, t) },
      { label: label("grants", t), value: grants(d.initial_grants) || "—" },
    ];
  },
  activate_restore: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("candidate", t), value: String(d.candidate_id ?? "—"), code: true },
      { label: label("restoreMode", t), value: String(d.mode ?? "—") },
      ...(text(d.loss_statement) ? [{ label: label("lossStatement", t), value: d.loss_statement as string }] : []),
    ];
  },
  plan_maintenance: (p, t) => {
    const d = p as Record<string, unknown>;
    const lines: SummaryLine[] = [{ label: label("maintenanceKind", t), value: String(d.kind ?? "—") }];
    if (text(d.reason)) lines.push({ label: label("reason", t), value: d.reason as string });
    return lines;
  },
  upgrade: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("targetFormat", t), value: String(d.target_format ?? "—") },
      { label: label("plan", t), value: JSON.stringify(d.migration_plan_ref ?? "") },
    ];
  },
  diagnose: (p, t) => [{ label: label("scope", t), value: String((p as Record<string, unknown>).scope ?? "—") }],
  maintain: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("plan", t), value: JSON.stringify(d.plan_ref ?? "") },
      { label: label("approval", t), value: JSON.stringify(d.approval_ref ?? "") },
    ];
  },
  configure_replica: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("destination", t), value: String(d.destination_handle ?? "—") },
      { label: label("credential", t), value: String(d.credential_handle ?? "—") },
      { label: label("remoteIdentity", t), value: String(d.expected_remote_identity ?? "—"), code: true },
    ];
  },
  push_replica: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("replica", t), value: String(d.replica_id ?? "—"), code: true },
      { label: label("snapshot", t), value: String(d.local_revision ?? "—"), code: true },
    ];
  },
  fetch_replica: (p, t) => {
    const d = p as Record<string, unknown>;
    return [
      { label: label("replica", t), value: String(d.replica_id ?? "—"), code: true },
      { label: label("remoteRevision", t), value: String(d.expected_remote_revision ?? "—"), code: true },
    ];
  },
};

/**
 * Summarise the frozen preview request.
 *
 * @param request - the exact `preview.request` object the commit will send.
 * @param t - the locale translate function.
 */
export function commitSummary(request: Fields, t: Translate): CommitSummary {
  const action = String(request.action ?? "");
  const payload = (typeof request.payload === "object" && request.payload !== null) ? request.payload as Json : ({} as Json);
  const lines = (summaryFor[action] ?? (() => [] as readonly SummaryLine[]))(payload, t);
  const risk = action === "initialize" ? t("impact") : undefined;
  return {
    title: t(action) || action,
    lines,
    ...(risk !== undefined ? { risk } : {}),
  };
}
