/**
 * The declarative owner-action field table, and the pure derivations the owner surface
 * renders through.
 *
 * This file replaces the 14-branch `if (action && field.name)` chain that used to live in
 * `workspace.tsx` with one `Record<ManagementAction, readonly FieldSpec[]>`. A `FieldSpec`
 * names the wire field, its label/help keys, a control *kind*, whether it is required, its
 * wire format (so validation and the "Advanced (raw JSON)" fallback stay one source), and —
 * for `select` fields — which trusted Host list feeds the options.
 *
 * What is deliberately kept out of here: any React, any DOM, and any live `Snapshot` import
 * beyond its *type*. The derivations below (`effectiveValues`, `fieldError`, `specFor`) are
 * pure functions so `actions.test.ts` can pin them without a Host; the component in
 * `actions.tsx` is only a renderer of this table.
 *
 * The source of truth for **which** fields exist is `management.ts`. Nothing here invents a
 * wire field: every `FieldSpec.name` is one of the fields `management[action]` already
 * declares. `actions.test.ts` enforces that both ways (every action has a spec, and every
 * spec names exactly the management fields for that action).
 *
 * @module adapters/dsh/client/pages/action-forms
 */
import type { LocaleKey } from "../locales.ts";
import { effectiveFields, management, type ManagementAction } from "../management.ts";
import type { OwnerContext } from "../protocol.ts";

/** How one wire field is rendered. `json` is the honest last resort for opaque refs. */
export type ControlKind =
  | "text" | "number" | "textarea" | "select"
  | "rights" | "delegable" | "scope" | "subject"
  | "limits" | "grants" | "source" | "selection" | "textlist"
  | "approval" | "json";

/** Which trusted Host list (or fixed domain enum) feeds a `select` control's options. */
export type FieldOptions =
  | "root_handles" | "source_handles" | "destination_handles" | "backup_handles"
  | "replica_handles" | "replicas" | "grants" | "candidates"
  | "restore_mode" | "maintenance_kind";

export interface FieldSpec {
  /** The wire field name `formPayload` reads and the Host decoder validates. */
  readonly name: string;
  readonly label: LocaleKey;
  readonly help?: LocaleKey;
  readonly kind: ControlKind;
  readonly required: boolean;
  /** The wire format `management.ts` declared for this field; drives validation + Advanced. */
  readonly format?: "json" | "list" | "number";
  /** For `kind: "select"`: the list that supplies the options. */
  readonly options?: FieldOptions;
}

function f(name: string, label: LocaleKey, kind: ControlKind, required: boolean, extra: { format?: FieldSpec["format"]; help?: LocaleKey; options?: FieldOptions } = {}): FieldSpec {
  return { name, label, kind, required, ...(extra.format !== undefined ? { format: extra.format } : {}), ...(extra.help !== undefined ? { help: extra.help } : {}), ...(extra.options !== undefined ? { options: extra.options } : {}) };
}

/** The one table. Ordered exactly as `management[action]`, so the two can be diffed in tests. */
export const actionSpecs: Readonly<Record<ManagementAction, readonly FieldSpec[]>> = {
  initialize: [
    f("root_handle", "rootHandle", "select", true, { options: "root_handles" }),
    f("source_descriptor", "sourceDescriptor", "source", true, { format: "json", help: "actionsSourceHelp" }),
    f("initial_grants", "grants", "grants", true, { format: "json", help: "actionsInitialGrantsHelp" }),
    f("limits", "limitsSummary", "limits", true, { format: "json", help: "actionsLimitsHelp" }),
  ],
  bind: [
    f("source_descriptor", "sourceDescriptor", "source", true, { format: "json", help: "actionsSourceHelp" }),
    f("mapping_evidence", "mapping", "json", true, { format: "json", help: "actionsMappingHelp" }),
    f("reason", "reason", "text", true, { help: "actionsReasonHelp" }),
  ],
  rebind: [
    f("source_descriptor", "sourceDescriptor", "source", true, { format: "json", help: "actionsSourceHelp" }),
    f("mapping_evidence", "mapping", "json", true, { format: "json", help: "actionsMappingHelp" }),
    f("reason", "reason", "text", true, { help: "actionsReasonHelp" }),
  ],
  grant: [
    f("subject", "subject", "subject", true, { format: "json", help: "subjectScopeHint" }),
    f("rights", "rights", "rights", true, { format: "list", help: "rightsHint" }),
    f("scope", "scope", "scope", true, { format: "json", help: "actionsScopeHelp" }),
    f("expires_at", "expiresAt", "number", false, { format: "number", help: "actionsExpiresHelp" }),
    f("delegable_rights", "delegableRights", "delegable", false, { format: "list", help: "delegableRightsHint" }),
    f("reason", "reason", "text", true, { help: "actionsReasonHelp" }),
  ],
  revoke: [
    f("grant_id", "identifier", "select", true, { options: "grants", help: "actionsRevokeGrantHelp" }),
    f("reason", "reason", "text", true, { help: "actionsReasonHelp" }),
  ],
  takeover: [
    f("invocation_id", "invocationId", "text", true, { help: "actionsInvocationHelp" }),
    f("new_lead_session_id", "newLead", "text", true, { help: "actionsNewLeadHelp" }),
    f("reason", "reason", "text", true, { help: "actionsReasonHelp" }),
  ],
  assign_reviewer: [
    f("proposal_ref", "proposal", "json", true, { format: "json", help: "actionsProposalHelp" }),
    f("reviewer_session_id", "reviewer", "text", true, { help: "actionsReviewerHelp" }),
    f("delegated_rights", "rights", "rights", true, { format: "list", help: "actionsReviewerRightsHelp" }),
  ],
  pause: [
    f("reason", "reason", "text", true, { help: "actionsReasonHelp" }),
  ],
  resume: [
    f("reason", "reason", "text", true, { help: "actionsReasonHelp" }),
    f("diagnostic_ref", "diagnostic", "json", true, { format: "json", help: "actionsDiagnosticHelp" }),
  ],
  inventory_import: [
    f("source_handle", "sourceHandle", "select", true, { options: "source_handles" }),
    f("selection", "selection", "textlist", true, { format: "json", help: "actionsImportSelectionHelp" }),
    f("budget", "budget", "number", true, { format: "number", help: "actionsBudgetHelp" }),
  ],
  commit_import: [
    f("inventory_id", "inventory", "text", true, { help: "actionsInventoryHelp" }),
    f("accepted_exceptions", "exceptions", "textlist", true, { format: "json", help: "actionsExceptionsHelp" }),
    f("approval_ref", "approval", "json", true, { format: "json", help: "actionsApprovalHelp" }),
  ],
  export: [
    f("revision", "snapshot", "text", true, { help: "actionsRevisionHelp" }),
    f("selection", "selection", "selection", true, { format: "json", help: "exportSelectedHint" }),
    f("destination_handle", "destination", "select", true, { options: "destination_handles" }),
    f("overwrite_approval", "approval", "json", false, { format: "json", help: "actionsApprovalHelp" }),
  ],
  backup: [
    f("revision", "snapshot", "text", true, { help: "actionsRevisionHelp" }),
    f("destination_handle", "destination", "select", true, { options: "destination_handles" }),
  ],
  restore: [
    f("backup_handle", "backupHandle", "select", true, { options: "backup_handles", help: "actionsBackupHandleHelp" }),
    f("mapping_evidence", "mapping", "json", true, { format: "json", help: "actionsMappingHelp" }),
  ],
  relocate: [
    f("destination_handle", "destination", "select", true, { options: "destination_handles" }),
    f("source_stop_evidence", "stopEvidence", "json", true, { format: "json", help: "actionsStopEvidenceHelp" }),
    f("mapping_evidence", "mapping", "json", true, { format: "json", help: "actionsMappingHelp" }),
    f("source_descriptor", "sourceDescriptor", "source", true, { format: "json", help: "actionsSourceHelp" }),
    f("initial_grants", "grants", "grants", true, { format: "json", help: "actionsInitialGrantsHelp" }),
    f("approval_ref", "approval", "json", true, { format: "json", help: "actionsApprovalHelp" }),
  ],
  activate_restore: [
    f("candidate_id", "candidate", "select", true, { options: "candidates", help: "actionsCandidateHelp" }),
    f("mode", "restoreMode", "select", true, { options: "restore_mode", help: "actionsRestoreModeHelp" }),
    f("source_descriptor", "sourceDescriptor", "source", true, { format: "json", help: "actionsSourceHelp" }),
    f("initial_grants", "grants", "grants", true, { format: "json", help: "actionsInitialGrantsHelp" }),
    f("approval_ref", "approval", "json", true, { format: "json", help: "actionsApprovalHelp" }),
    f("source_stop_evidence", "stopEvidence", "json", true, { format: "json", help: "actionsStopEvidenceHelp" }),
    f("final_head_ref", "approval", "json", false, { format: "json", help: "actionsApprovalHelp" }),
    f("loss_statement", "lossStatement", "textarea", false, { help: "actionsLossStatementHelp" }),
  ],
  plan_maintenance: [
    f("kind", "maintenanceKind", "select", true, { options: "maintenance_kind", help: "actionsMaintenanceKindHelp" }),
    f("backup_handle", "backupHandle", "select", false, { options: "backup_handles", help: "actionsBackupHandleHelp" }),
    f("content_digests", "contentDigests", "textlist", false, { format: "list", help: "actionsContentDigestsHelp" }),
    f("source_handle", "sourceHandle", "select", false, { options: "source_handles" }),
    f("target_format", "targetFormat", "text", false, { help: "actionsTargetFormatHelp" }),
    f("reason", "reason", "text", true, { help: "actionsReasonHelp" }),
  ],
  upgrade: [
    f("target_format", "targetFormat", "text", true, { help: "actionsTargetFormatHelp" }),
    f("migration_plan_ref", "plan", "json", true, { format: "json", help: "actionsPlanHelp" }),
  ],
  diagnose: [
    f("scope", "scope", "text", true, { help: "actionsDiagnoseScopeHelp" }),
  ],
  maintain: [
    f("plan_ref", "plan", "json", true, { format: "json", help: "actionsPlanHelp" }),
    f("approval_ref", "approval", "approval", true, { format: "json", help: "actionsApprovalHelp" }),
  ],
  configure_replica: [
    f("destination_handle", "destination", "select", true, { options: "replica_handles", help: "actionsReplicaHandleHelp" }),
    f("credential_handle", "credential", "text", true, { help: "credentialNetworkHint" }),
    f("expected_remote_identity", "remoteIdentity", "text", true, { help: "remoteIdentityNetworkHint" }),
  ],
  push_replica: [
    f("replica_id", "replica", "select", true, { options: "replicas", help: "actionsReplicaHelp" }),
    f("local_revision", "snapshot", "text", true, { help: "localRevisionHint" }),
  ],
  fetch_replica: [
    f("replica_id", "replica", "select", true, { options: "replicas", help: "actionsReplicaHelp" }),
    f("expected_remote_revision", "remoteRevision", "text", true, { help: "actionsRemoteRevisionHelp" }),
  ],
};

/** The specs for one action, never a partial table. */
export function specFor(action: ManagementAction): readonly FieldSpec[] {
  return actionSpecs[action];
}

/** The wire format `management.ts` declared for an action's field, so validation stays in sync. */
export function formatOf(action: ManagementAction, name: string): "json" | "list" | "number" | undefined {
  return (management[action] as readonly { name: string; format?: "json" | "list" | "number" }[]).find(field => field.name === name)?.format;
}

/**
 * The values the form renders and submits, with the same "default, not override" rule as
 * `management.effectiveFields` — but expressed as one pure function for every dependent
 * value the old component synthesised across three `useEffect`s.
 *
 * - `initialize` fills the owner read/project grant and the client-local limits (via
 *   `effectiveFields`) when the operator has not touched them;
 * - `push_replica.local_revision` is always the current trusted snapshot revision;
 * - `configure_replica.credential_handle` is the literal `"none"`, and
 *   `expected_remote_identity` is the selected replica capability's own identity.
 *
 * An operator-supplied value (including one deliberately cleared) always wins over a
 * default; the test is `=== undefined`, never truthiness.
 * @param action - the selected action.
 * @param values - the operator's current form values.
 * @param ctx - trusted facts from the snapshot (owner, current read revision).
 * @returns the canonical values to render and submit.
 */
export function effectiveValues(
  action: ManagementAction,
  values: Readonly<Record<string, string | undefined>>,
  ctx: { readonly owner?: OwnerContext | undefined; readonly readRevision?: string | undefined },
): Readonly<Record<string, string | undefined>> {
  let result = effectiveFields(action, values, ctx.owner?.current_owner);
  if (action === "push_replica" && ctx.readRevision !== undefined) {
    result = { ...result, local_revision: ctx.readRevision };
  }
  if (action === "configure_replica") {
    const chosen = (ctx.owner?.replica_handles ?? []).find(capability => capability.handle === result.destination_handle);
    if (result.credential_handle === undefined) result = { ...result, credential_handle: "none" };
    if (result.expected_remote_identity === undefined && chosen !== undefined) {
      result = { ...result, expected_remote_identity: chosen.identity };
    }
  }
  return result;
}

/**
 * A per-field validation verdict, mirroring `formPayload`'s rules exactly but independently
 * per field so the surface can show an error *next to the offending control* instead of one
 * sentence at the bottom. Returns a locale key, translated by the component.
 * @param spec - the field's spec.
 * @param value - the effective value for that field.
 * @returns a locale key naming the defect, or undefined when the field is legal.
 */
export function fieldError(spec: FieldSpec, value: string | undefined): LocaleKey | undefined {
  const text = (value ?? "").trim();
  if (text === "") return spec.required ? "actionsRequired" : undefined;
  if (spec.format === "json") {
    try { JSON.parse(text); } catch { return "actionsMalformedJson"; }
  } else if (spec.format === "list") {
    const items = text.split(/[,\n]/u).map(item => item.trim()).filter(Boolean);
    if (items.length === 0) return "actionsEmptyList";
  } else if (spec.format === "number") {
    const number = Number(text);
    if (!Number.isSafeInteger(number) || number < 1) return "actionsInvalidNumber";
  }
  return undefined;
}
