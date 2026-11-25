/**
 * Re-expressed owner-form widgets, built only from `ui/primitives.tsx`.
 *
 * These replace the older `../fields.tsx` controls with the same canonical-JSON contract but
 * a11y-correct anatomy: a `Field` renders its `<label htmlFor>` *outside* the control (no
 * label-wrapping-a-button), errors are wired through `aria-describedby`/`aria-invalid`, and the
 * two rights groups are visually distinct (`variant:"grant"` vs `"delegable"`). The raw JSON
 * for a structured field stays reachable behind an "Advanced" disclosure whose `name` is the
 * frozen wire-field anchor (`[name="initial_grants"]`, `[name="limits"]`, `[name="subject"]`,
 * `[name="scope"]`, `[name="selection"]`, `[name="source_descriptor"]`), so the structured
 * control and the advanced textarea can never disagree: both read/write one canonical string.
 *
 * No control here infers an identity the Host did not report: world, workspace, subject and
 * handle options all come from the caller (the snapshot), never from a typed guess.
 *
 * @module adapters/dsh/client/pages/fields
 */
import { useState, type ReactNode } from "react";
import type { Translate } from "../locales.ts";
import { limitsJson, LIMIT_FIELDS, ownerGrantJson, parseLimits, type OwnerSubject } from "../management.ts";
import { grantSubjects, type OwnerContext } from "../protocol.ts";
import { CheckboxGroup, Disclosure, Field, Input, Select, Textarea } from "../ui/primitives.tsx";

/** The exact rights the archive knows. Ordered for stable rendering. */
export const RIGHTS: readonly string[] = ["read", "open", "lead", "member-submit", "review", "organize"];

/** A rights group serialised to the canonical comma-joined string `formPayload` reads. */
export function RightsGroupControl({ name, value, onChange, t, variant }: {
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly t: Translate;
  readonly variant: "grant" | "delegable";
}): ReactNode {
  const selected = value.split(/[,\n]/u).map(item => item.trim()).filter(Boolean);
  return (
    <CheckboxGroup
      name={name}
      legend={t(variant === "grant" ? "rightsLegend" : "delegableRightsLegend")}
      caption={t(variant === "grant" ? "rightsHint" : "delegableRightsHint")}
      options={RIGHTS.map(right => ({ value: right, label: right }))}
      value={selected}
      variant={variant}
      onChange={next => onChange(next.join(","))}
    />
  );
}

/** A grant scope serialised to its canonical JSON object. The `aria` props wire the visible
 *  `Field` label to the primary `select`, so the control has an accessible name. */
export function ScopeControl({ name, value, onChange, t, aria }: {
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly t: Translate;
  readonly aria: { readonly id: string; readonly "aria-describedby"?: string; readonly "aria-invalid"?: true };
}): ReactNode {
  const parsed = ((): { kind?: string; invocation_id?: string; attempt_id?: string; proposal_id?: string } => {
    try { const v: unknown = JSON.parse(value || "{}"); return typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, string> : {}; } catch { return {}; }
  })();
  const kind = parsed.kind ?? "";
  const refKey = kind === "invocation" ? "invocation_id" : kind === "attempt" ? "attempt_id" : kind === "proposal" ? "proposal_id" : undefined;
  const ref = refKey === undefined ? "" : (parsed[refKey as keyof typeof parsed] as string | undefined) ?? "";
  return (
    <div className="ensemble-scope">
      <Select
        {...aria}
        name={`${name}_kind`}
        value={kind}
        onChange={event => {
          const next = event.target.value;
          if (next === "") onChange("");
          else if (next === "project") onChange(JSON.stringify({ kind: next }));
          else onChange(JSON.stringify({ kind: next, [`${next}_id`]: "" }));
        }}
      >
        <option value="">—</option>
        {["project", "invocation", "attempt", "proposal"].map(scope => <option key={scope} value={scope}>{scope}</option>)}
      </Select>
      {refKey !== undefined && (
        <Input
          name={name}
          value={ref}
          placeholder={t("identifier")}
          onChange={event => onChange(JSON.stringify({ kind, [refKey]: event.target.value }))}
        />
      )}
      {kind === "project" && <input type="hidden" name={name} value={JSON.stringify({ kind: "project" })} />}
    </div>
  );
}

/** A grant subject picker: owner first, then the Host's session candidates. The `aria` props
 *  wire the visible `Field` label to the primary `select`, giving it an accessible name. */
export function SubjectControl({ name, value, onChange, t, owner, aria }: {
  readonly name: string;
  readonly value: string | undefined;
  readonly onChange: (value: string) => void;
  readonly t: Translate;
  readonly owner: OwnerContext | undefined;
  readonly aria: { readonly id: string; readonly "aria-describedby"?: string; readonly "aria-invalid"?: true };
}): ReactNode {
  const selection = grantSubjects(owner);
  const chosen = ((): Record<string, unknown> => { try { const v: unknown = JSON.parse(value ?? "{}"); return typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {}; } catch { return {}; } })();
  const chosenKey = chosen.kind === "session" ? `session:${String(chosen.sessionId)}` : chosen.kind === "owner" ? "owner" : "";
  const display = (candidate: { sessionId: string; rootSessionId: string; name?: string; depth?: number; activity?: "running" | "inactive" }): string => {
    const short = candidate.sessionId.slice(0, 6);
    const role = candidate.depth === 0 || candidate.rootSessionId === candidate.sessionId ? t("subjectRoot") : t("subjectChild");
    const state = candidate.activity === "running" ? ` · ${t("activityRunning")}` : candidate.activity === "inactive" ? ` · ${t("activityIdle")}` : "";
    return `${candidate.name ?? "session"} · ${short} · ${role}${state}`;
  };
  const sessions = owner?.grant_subjects ?? [];
  return (
    <div className="ensemble-subject">
      <Select
        {...aria}
        name={`${name}_select`}
        value={chosenKey}
        onChange={event => {
          const key = event.target.value;
          if (key === "") { onChange(""); return; }
          if (key === "owner" && owner !== undefined) onChange(JSON.stringify({ kind: "owner", ownerId: owner.current_owner.ownerId, hostAuthorityId: owner.current_owner.hostAuthorityId }));
          else {
            const candidate = sessions.find(c => `session:${c.sessionId}` === key);
            if (candidate !== undefined) onChange(JSON.stringify({ kind: "session", sessionId: candidate.sessionId, rootSessionId: candidate.rootSessionId }));
          }
        }}
      >
        <option value="">—</option>
        <option value="owner">owner (authenticated)</option>
        {sessions.map(candidate => <option key={candidate.sessionId} value={`session:${candidate.sessionId}`}>{display(candidate)}</option>)}
      </Select>
      <input type="hidden" name={name} value={value ?? ""} />
      {/* When candidates exist, the `Field` wrapper owns the help (`subjectScopeHint`), so the
          control must not repeat it. Only the genuinely-different empty case adds its own line. */}
      {sessions.length === 0 && (
        <span className="ens-field__help">{selection.reason ?? t("subjectEmptyFallback")}</span>
      )}
    </div>
  );
}

/** Structured archive-limits editor bound to the same canonical JSON as `[name="limits"]`. */
export function LimitsControl({ value, onChange, t }: { readonly value: string; readonly onChange: (value: string) => void; readonly t: Translate }): ReactNode {
  const parsed = parseLimits(value) ?? {};
  const set = (key: string, next: string): void => {
    const number = Number(next);
    const rest = { ...parsed };
    if (next.trim() === "" || !Number.isSafeInteger(number) || number < 1) delete rest[key];
    else rest[key] = number;
    onChange(limitsJson(rest));
  };
  return (
    <div className="ensemble-limits">
      {LIMIT_FIELDS.map(([key, label]) => (
        <Field key={key} label={t(label)} help={t(`${label}Hint` as never)} required>
          {aria => (
            <span className="ensemble-limit-control">
              <Input {...aria} name={`limit_${key}`} type="number" min={1} value={String(parsed[key] ?? "")} onChange={event => set(key, event.target.value)} />
              <span className="ensemble-muted">{t(key.startsWith("page_items") || key.startsWith("concurrent_uploads") ? "countUnit" : "bytesUnit")}</span>
            </span>
          )}
        </Field>
      ))}
    </div>
  );
}

/** The owner's minimal read/project grant, as a checkbox; never asks for an identity. */
export function OwnerGrantControl({ owner, value, onChange, t }: {
  readonly owner: OwnerSubject | undefined;
  readonly value: string | undefined;
  readonly onChange: (value: string) => void;
  readonly t: Translate;
}): ReactNode {
  const enabled = value === undefined ? owner !== undefined : value.trim() !== "" && value.trim() !== "[]";
  return (
    <Field label={t("ownerReadAccess")} help={owner === undefined ? t("actionsOwnerUnavailable") : t("actionsInitialGrantsHelp")}>
      {aria => (
        <label className="ens-cbg__opt">
          <input
            {...aria}
            type="checkbox"
            checked={enabled}
            disabled={owner === undefined}
            onChange={event => {
              if (owner === undefined) return;
              onChange(event.target.checked ? ownerGrantJson(owner) : "[]");
            }}
          />
          <span>{t("ownerReadAccess")}</span>
        </label>
      )}
    </Field>
  );
}

/** Export selection: full snapshot or an explicit id list, canonical JSON array. */
export function SelectionControl({ name, value, onChange, t }: { readonly name: string; readonly value: string; readonly onChange: (value: string) => void; readonly t: Translate }): ReactNode {
  const [mode, setMode] = useState<"full" | "selected">(() => { try { const v: unknown = JSON.parse(value || "[]"); return Array.isArray(v) && v.length > 0 ? "selected" : "full"; } catch { return "full"; } });
  const list = ((): string[] => { try { const v: unknown = JSON.parse(value || "[]"); return Array.isArray(v) ? v.filter((item): item is string => typeof item === "string") : []; } catch { return []; } })();
  return (
    <div className="ensemble-selection">
      <div className="ens-cbg__grid">
        <label className="ens-cbg__opt"><input type="radio" name={`${name}_mode`} checked={mode === "full"} onChange={() => { setMode("full"); onChange("[]"); }} /><span>{t("exportFull")}</span></label>
        <label className="ens-cbg__opt"><input type="radio" name={`${name}_mode`} checked={mode === "selected"} onChange={() => setMode("selected")} /><span>{t("exportSelected")}</span></label>
      </div>
      {mode === "selected" && <Textarea name={name} value={list.join("\n")} placeholder={t("exportSelectedHint")} onChange={event => onChange(JSON.stringify(event.target.value.split("\n").map(x => x.trim()).filter(Boolean)))} />}
      {mode === "full" && <input type="hidden" name={name} value="[]" />}
      <span className="ens-field__help">{mode === "full" ? t("exportFullHint") : t("exportSelectedHint")}</span>
    </div>
  );
}

/** A newline-separated id list, canonical JSON array or comma-joined string. */
export function TextListControl({ name, value, onChange, format, t }: {
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly format: "json" | "list";
  readonly t: Translate;
}): ReactNode {
  if (format === "json") {
    const list = ((): string[] => { try { const v: unknown = JSON.parse(value || "[]"); return Array.isArray(v) ? v.filter((item): item is string => typeof item === "string") : []; } catch { return []; } })();
    return <Textarea name={name} value={list.join("\n")} onChange={event => onChange(JSON.stringify(event.target.value.split("\n").map(x => x.trim()).filter(Boolean)))} />;
  }
  return <Input name={name} value={value} onChange={event => onChange(event.target.value)} placeholder={t("actionsTextListHint")} />;
}

/** An `AuthorityRef` (`{approval_id}`) edited through a real input, JSON behind Advanced. */
export function ApprovalControl({ name, value, onChange, t }: { readonly name: string; readonly value: string; readonly onChange: (value: string) => void; readonly t: Translate }): ReactNode {
  const parsed = ((): { approval_id?: string } => { try { const v: unknown = JSON.parse(value || "{}"); return typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, string> : {}; } catch { return {}; } })();
  return (
    <div className="ensemble-scope">
      <Input name={name} value={parsed.approval_id ?? ""} placeholder={t("approvalTarget")} onChange={event => onChange(JSON.stringify({ approval_id: event.target.value }))} />
    </div>
  );
}

/** A `source_descriptor` (`{worldIdentity, canonicalAddress, nativeWorkspaceRef}`). */
export function SourceControl({ name, value, onChange, t, world, worldReason, choices, workspaceReason }: {
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly t: Translate;
  readonly world: string | undefined;
  readonly worldReason: string | undefined;
  readonly choices: readonly { readonly workspace_id: string; readonly title: string; readonly path: string }[];
  readonly workspaceReason: string | undefined;
}): ReactNode {
  const parsed = ((): { worldIdentity?: string; canonicalAddress?: string; nativeWorkspaceRef?: string } => { try { const v: unknown = JSON.parse(value || "{}"); return typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, string> : {}; } catch { return {}; } })();
  return (
    <div className="ensemble-form">
      <Field label={t("world")} help={world === undefined ? worldReason ?? t("actionsSourceWorldUnavailable") : undefined}>
        {aria => (
          world === undefined
            ? <span className="ensemble-muted" {...aria}>{worldReason ?? t("actionsSourceWorldUnavailable")}</span>
            : <Input {...aria} name={`${name}_world`} value={world} readOnly />
        )}
      </Field>
      <Field label={t("workspace")} help={choices.length === 0 ? workspaceReason ?? t("noWorkspace") : undefined}>
        {aria => (
          <Select
            {...aria}
            name={`${name}_workspace`}
            value={parsed.nativeWorkspaceRef ?? ""}
            onChange={event => {
              const choice = choices.find(c => c.workspace_id === event.target.value);
              if (choice !== undefined) onChange(JSON.stringify({ worldIdentity: world ?? parsed.worldIdentity ?? "", canonicalAddress: choice.path, nativeWorkspaceRef: choice.workspace_id }));
            }}
          >
            <option value="">—</option>
            {choices.map(choice => <option key={choice.workspace_id} value={choice.workspace_id}>{choice.title} · {choice.path}</option>)}
          </Select>
        )}
      </Field>
      {parsed.nativeWorkspaceRef !== undefined && (
        <span className="ens-field__help">{t("canonicalAddress")}: <code>{parsed.canonicalAddress ?? "—"}</code> · {t("workspaceRef")}: <code>{parsed.nativeWorkspaceRef}</code></span>
      )}
      <input type="hidden" name={name} value={value} />
    </div>
  );
}

/** The frozen wire-field anchor: a raw JSON textarea behind an Advanced disclosure. */
export function AdvancedJsonControl({ name, value, onChange, t }: { readonly name: string; readonly value: string; readonly onChange: (value: string) => void; readonly t: Translate }): ReactNode {
  return (
    <Disclosure summary={t("advancedJson")}>
      <Textarea name={name} value={value} onChange={event => onChange(event.target.value)} spellCheck={false} />
    </Disclosure>
  );
}
