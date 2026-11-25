/**
 * Structured form primitives for the owner forms.
 *
 * These are presentation-only controls. They keep a *canonical JSON string* as the value
 * the parent form submits (`formPayload` reads `values[field.name]`), while letting the
 * operator edit the field through a real control instead of a raw JSON textarea. The raw
 * textarea remains reachable behind the "Advanced (raw JSON)" disclosure for exactly the
 * fields whose wire contract is a JSON value, so the frozen gate anchors
 * (`[name="initial_grants"]`, `[name="limits"]`) keep existing and the two views can never
 * disagree: both read/write the same canonical string.
 *
 * No control here infers an identity or a world: defaults come from the parent, which takes
 * the owner subject from the Host and the limits from the client-local `DEFAULT_LIMITS`.
 */
import { useEffect, useState, type ReactNode } from "react";
import { parseLimits, LIMIT_FIELDS, type OwnerSubject, limitsJson, ownerGrantJson } from "./management.ts";
import { grantSubjects, type GrantSubjectCandidate } from "./protocol.ts";
import type { Translate } from "./locales.ts";

/** A labelled control with consistent layout, help text and an optional "required" marker. */
export function Field({ label, hint, required, children }: { readonly label: ReactNode; readonly hint?: ReactNode; readonly required?: boolean; readonly children: ReactNode }): ReactNode {
  return (
    <label className="ensemble-field">
      <span className="ensemble-field-label">{label}{required === true ? <span className="ensemble-required"> *</span> : null}</span>
      <span className="ensemble-field-control">{children}</span>
      {hint !== undefined ? <span className="ensemble-field-hint">{hint}</span> : null}
    </label>
  );
}

/** A text/select wrapper keeps the value a controlled React input while still carrying `name` for the frozen gates. */
export function TextControl({ name, value, onChange, required, placeholder, type = "text" }: { readonly name?: string; readonly value: string; readonly onChange: (value: string) => void; readonly required?: boolean; readonly placeholder?: string; readonly type?: "text" | "number" }): ReactNode {
  return <input name={name} type={type} value={value} required={required} placeholder={placeholder} onChange={event => onChange(event.target.value)} />;
}

export function SelectControl({ name, value, onChange, options, placeholder, required }: { readonly name?: string; readonly value: string; readonly onChange: (value: string) => void; readonly options: readonly { readonly value: string; readonly label: string }[]; readonly placeholder?: string; readonly required?: boolean }): ReactNode {
  return (
    <select name={name} value={value} required={required} onChange={event => onChange(event.target.value)}>
      <option value="">{placeholder ?? "—"}</option>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  );
}

/** A checkbox that maps to a JSON string the submit path understands. */
export function CheckControl({ checked, onChange, label }: { readonly checked: boolean; readonly onChange: (checked: boolean) => void; readonly label: ReactNode }): ReactNode {
  return (
    <label className="ensemble-checkbox">
      <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

/** The owner's minimal read/project grant, as a checkbox that never asks for an identity. */
export function OwnerReadGrant({ owner, value, onChange, t }: { readonly owner: OwnerSubject | undefined; readonly value: string | undefined; readonly onChange: (value: string) => void; readonly t: Translate }): ReactNode {
  // `value === undefined` means the operator has not touched it: default on. Once touched,
  // the canonical string is authoritative — the same rule as `effectiveFields`.
  const enabled = value === undefined ? owner !== undefined : value.trim() !== "" && value.trim() !== "[]";
  return (
    <CheckControl
      checked={enabled}
      onChange={checked => {
        if (owner === undefined) return;
        onChange(checked ? ownerGrantJson(owner) : "[]");
      }}
      label={<>{t("ownerReadAccess")} {owner === undefined ? <span className="ensemble-muted">{t("forbidden")}</span> : null}</>}
    />
  );
}

/** Structured archive-limits editor, bound to the same canonical JSON string as `[name="limits"]`. */
export function LimitsEditor({ value, onChange, t }: { readonly value: string; readonly onChange: (value: string) => void; readonly t: Translate }): ReactNode {
  const parsed = parseLimits(value) ?? {};
  const units: Readonly<Record<string, string>> = {
    inline_input_bytes: t("bytesUnit"),
    response_bytes: t("bytesUnit"),
    artifact_bytes: t("bytesUnit"),
    upload_chunk_bytes: t("bytesUnit"),
    upload_total_bytes: t("bytesUnit"),
    concurrent_uploads: t("countUnit"),
    page_items: t("countUnit"),
  };
  const hints: Readonly<Record<string, string>> = {
    inline_input_bytes: t("limitInlineInputBytesHint"),
    response_bytes: t("limitResponseBytesHint"),
    artifact_bytes: t("limitArtifactBytesHint"),
    upload_chunk_bytes: t("limitUploadChunkBytesHint"),
    upload_total_bytes: t("limitUploadTotalBytesHint"),
    concurrent_uploads: t("limitConcurrentUploadsHint"),
    page_items: t("limitPageItemsHint"),
  };
  const set = (key: string, next: number | undefined): void => {
    if (next === undefined || !Number.isSafeInteger(next) || next < 1) {
      const rest = { ...parsed };
      delete rest[key];
      onChange(limitsJson(rest));
      return;
    }
    onChange(limitsJson({ ...parsed, [key]: next }));
  };
  const missing = LIMIT_FIELDS.filter(([key]) => parsed[key] === undefined).map(([, label]) => label);
  return (
    <div className="ensemble-limits">
      {LIMIT_FIELDS.map(([key, label]) => (
        <Field key={key} label={t(label)} hint={hints[key]} required>
          <span className="ensemble-limit-control">
            <TextControl
              name={`limit_${key}`}
              type="number"
              value={String(parsed[key] ?? "")}
              onChange={text => set(key, text === "" ? undefined : Number(text))}
              required
            />
            <span className="ensemble-muted">{units[key]}</span>
          </span>
        </Field>
      ))}
      {missing.length > 0 && <p className="ensemble-banner" role="alert">{t("limitsMissing")}{missing.map(labelKey => t(labelKey)).join(", ")}</p>}
    </div>
  );
}

/** A small disclosure that keeps a raw JSON textarea canonical, for advanced editing only. */
export function AdvancedJson({ name, value, onChange, t }: { readonly name: string; readonly value: string; readonly onChange: (value: string) => void; readonly t: Translate }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <details className="ensemble-advanced" open={open} onToggle={event => setOpen((event.target as HTMLDetailsElement).open)}>
      <summary>{t("advancedJson")}</summary>
      <textarea name={name} value={value} onChange={event => onChange(event.target.value)} spellCheck={false} />
    </details>
  );
}

const RIGHTS = ["read", "open", "lead", "member-submit", "review", "organize"] as const;
const SCOPES = ["project", "invocation", "attempt", "proposal"] as const;

/** A multi-select checkbox group for grant rights, serialized to the same canonical JSON list. */
export function RightsEditor({ value, onChange, t, legend, hint }: { readonly value: string; readonly onChange: (value: string) => void; readonly t: Translate; readonly legend?: string; readonly hint?: string }): ReactNode {
  const selected = value.split(/[,\n]/u).map(item => item.trim()).filter(Boolean);
  const toggle = (right: string, on: boolean): void => {
    const next = on ? [...new Set([...selected, right])] : selected.filter(item => item !== right);
    onChange(next.join(","));
  };
  return (
    <fieldset className="ensemble-rights">
      {legend !== undefined && <legend>{legend}</legend>}
      {hint !== undefined && <p className="ensemble-muted">{hint}</p>}
      <div className="ensemble-rights-grid">
        {RIGHTS.map(right => (
          <label className="ensemble-checkbox" key={right} title={right}>
            <input type="checkbox" checked={selected.includes(right)} onChange={event => toggle(right, event.target.checked)} />
            <span>{labelKey(right)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function labelKey(key: string): string {
  const map: Record<string, string> = {
    read: "read", open: "open", lead: "lead", "member-submit": "member submit", review: "review", organize: "organize",
  };
  return map[key] ?? key;
}

/** A scope selector for grants, serialized to the same canonical JSON object. */
export function ScopeEditor({ value, onChange, t }: { readonly value: string; readonly onChange: (value: string) => void; readonly t: Translate }): ReactNode {
  const parsed = ((): { kind: string; ref?: string } => { try { return JSON.parse(value || "{}") as { kind: string; ref?: string }; } catch { return { kind: "" }; } })();
  return (
    <div className="ensemble-scope">
      <select value={parsed.kind ?? ""} onChange={event => {
        const kind = event.target.value;
        if (kind === "") { onChange(""); return; }
        if (kind === "project") onChange(JSON.stringify({ kind }));
        else onChange(JSON.stringify({ kind, [`${kind === "invocation" ? "invocation" : kind === "attempt" ? "attempt" : "proposal"}_id`]: "" }));
      }}>
        <option value="">—</option>
        {SCOPES.map(scope => <option key={scope} value={scope}>{scope}</option>)}
      </select>
      {parsed.kind !== "" && parsed.kind !== "project" && <input placeholder={t("identifier")} value={parsed.ref ?? ""} onChange={event => onChange(JSON.stringify({ ...parsed, [`${parsed.kind === "invocation" ? "invocation" : parsed.kind === "attempt" ? "attempt" : "proposal"}_id`]: event.target.value }))} />}
    </div>
  );
}

/** Export selection editor: the wire contract is `ObjectId[]`; empty = complete snapshot,
 *  non-empty = specific artifact ids (unknown ids refused by the backend). This keeps the
 *  raw JSON behind Advanced, and gives the two real choices a normal control. */
export function SelectionEditor({ value, onChange, t }: { readonly value: string; readonly onChange: (value: string) => void; readonly t: Translate }): ReactNode {
  const [mode, setMode] = useState<"full" | "selected">(() => { try { const parsed: unknown = JSON.parse(value || "[]"); return Array.isArray(parsed) && parsed.length > 0 ? "selected" : "full"; } catch { return "full"; } });
  const list = ((): string[] => { try { const parsed: unknown = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []; } catch { return []; } })();
  return (
    <div className="ensemble-selection">
      <label className="ensemble-checkbox"><input type="radio" name="export_selection_mode" checked={mode === "full"} onChange={() => { setMode("full"); onChange("[]"); }} />{t("exportFull")}</label>
      <label className="ensemble-checkbox"><input type="radio" name="export_selection_mode" checked={mode === "selected"} onChange={() => setMode("selected")} />{t("exportSelected")}</label>
      {mode === "selected" && <textarea name="selection" value={list.join("\n")} placeholder={t("exportSelectedHint")} onChange={event => onChange(JSON.stringify(event.target.value.split("\n").map(x => x.trim()).filter(Boolean)))} />}
      <p className="ensemble-muted">{mode === "full" ? t("exportFullHint") : t("exportSelectedHint")}</p>
    </div>
  );
}

/** Convenience: keep a canonical JSON value in sync when a parent defaults arrive late (owner). */
export function useCanonicalJson(initial: string | undefined, owner: OwnerSubject | undefined, build: (owner: OwnerSubject) => string): [string | undefined, (value: string) => void] {
  const [touched, setTouched] = useState(initial !== undefined);
  const [value, setValue] = useState(initial);
  useEffect(() => {
    if (touched || owner === undefined || value !== undefined) return;
    setValue(build(owner));
  }, [touched, owner, value, build]);
  return [value, (next: string) => { setTouched(true); setValue(next); }];
}

/** Grant subject picker: owner variant first, then the Host's workspace-scoped session candidates. */
export function SubjectEditor({ owner, value, onChange, t }: {
  readonly owner: { readonly current_owner: OwnerSubject; readonly grant_subjects?: readonly GrantSubjectCandidate[]; readonly grant_subjects_reason?: string } | undefined;
  readonly value: string | undefined;
  readonly onChange: (value: string) => void;
  readonly t: Translate;
}): ReactNode {
  const selection = owner === undefined ? { subjects: [], reason: undefined } : grantSubjects(owner);
  const chosen = ((): Record<string, unknown> => { try { const parsed: unknown = JSON.parse(value ?? "{}"); return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; } catch { return {}; } })();
  const chosenKey = chosen.kind === "session" ? `session:${String(chosen.sessionId)}` : chosen.kind === "owner" ? "owner" : "";
  const display = (candidate: GrantSubjectCandidate): string => {
    const short = candidate.sessionId.slice(0, 6);
    // Root vs child is a real, stable Host fact (`depth === 0` or `rootSessionId === sessionId`),
    // never an invented name. Child shows its relation concisely; name (when present) is the
    // only human-readable label and is never fabricated.
    const role = candidate.depth === 0 || candidate.rootSessionId === candidate.sessionId ? t("subjectRoot") : t("subjectChild");
    const state = candidate.activity === "running" ? ` · ${t("activityRunning")}` : candidate.activity === "inactive" ? ` · ${t("activityIdle")}` : "";
    return `${candidate.name ?? "session"} · ${short} · ${role}${state}`;
  };
  return (
    <div className="ensemble-subject">
      <select name="subject_select" value={chosenKey} onChange={event => {
        const key = event.target.value;
        if (key === "") { onChange(""); return; }
        if (key === "owner" && owner !== undefined) onChange(JSON.stringify({ kind: "owner", ownerId: owner.current_owner.ownerId, hostAuthorityId: owner.current_owner.hostAuthorityId }));
        else {
          const candidate = (owner?.grant_subjects ?? []).find(c => `session:${c.sessionId}` === key);
          if (candidate !== undefined) onChange(JSON.stringify({ kind: "session", sessionId: candidate.sessionId, rootSessionId: candidate.rootSessionId }));
        }
      }}>
        <option value="">—</option>
        <option value="owner">owner (authenticated)</option>
        {(owner?.grant_subjects ?? []).map(candidate => <option key={candidate.sessionId} value={`session:${candidate.sessionId}`}>{display(candidate)}</option>)}
      </select>
      {(owner?.grant_subjects ?? []).length === 0
        ? <div className="ensemble-banner" role="status"><strong>{t("subjectEmptyTitle")}</strong><p>{selection.reason ?? t("subjectEmptyFallback")}</p><details><summary>{t("advancedJson")}</summary><code>{selection.reason ?? ""}</code></details></div>
        : <p className="ensemble-muted">{t("subjectScopeHint")}</p>}
    </div>
  );
}
