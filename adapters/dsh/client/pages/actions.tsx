/**
 * The owner surface: one declarative, per-action Review → Submit → Receipt pipeline.
 *
 * Rendered body-only by the shell, which owns the pane header, segment row, banner slot,
 * status line, `data-view` and `.ensemble-workspace`. This file never renders a second global
 * banner: conditions (`state.error`, partial, `uncertain_operation`, denied) are the shell's.
 * What it *does* own is the form, its own field errors, the review panel and the receipt.
 *
 * Two profiles, chosen by `projectId`:
 *  - `""` — the bootstrap: the session's project is unbound, so `initialize` is the only
 *    meaningful write, and it is the tab's first-run surface (direction-c-tab.md §5);
 *  - a real id — the bound owner sheet: a grouped `select[name="action"]` over the actions
 *    `management.ts` declares for this context, with a per-action field form.
 *
 * The safety boundary is unchanged: this file renders the controller's review→submit→receipt
 * state machine (`prepare`/`cancelPreview`/`submit`/`receipt`, `state.preview`,
 * `state.uncertain_operation`, `state.outcome`); it never re-implements it. Derivation of the
 * canonical values lives in `./action-forms.ts` (`effectiveValues`), so the form and the
 * submitted payload share one pure function.
 *
 * @module adapters/dsh/client/pages/actions
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SegmentViewProps } from "../workspace.tsx";
import type { Snapshot } from "../controller.ts";
import type { LocaleKey } from "../locales.ts";
import { formPayload, maintenanceActions, type ManagementAction } from "../management.ts";
import { deploymentSourceWorld, text, type Fields, type OwnerContext } from "../protocol.ts";
import { effectiveValues, fieldError, specFor, type FieldSpec } from "./action-forms.tsx";
import {
  AdvancedJsonControl, ApprovalControl, LimitsControl, OwnerGrantControl, RightsGroupControl,
  ScopeControl, SelectionControl, SourceControl, SubjectControl, TextListControl,
} from "./fields.tsx";
import { Button, DefinitionList, Disclosure, Field, Input, Select, StatusPill, Textarea } from "../ui/primitives.tsx";
import { EnvironmentSection } from "./environment-section.tsx";

/** The access actions shown when a project is bound (initialize/bind are bootstrap-only). */
const BOUND_ACCESS: readonly ManagementAction[] = ["grant", "revoke", "rebind", "takeover", "assign_reviewer", "pause", "resume"];

/** A display label for one action, from the dictionary. */
function actionLabel(action: ManagementAction, t: (key: LocaleKey) => string): string {
  return t(action);
}

/** A short, copyable revision for the bound line. */
function shortHex(value: string): string {
  return value.length > 14 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value;
}

/** Which trusted Host list a `select` field offers. */
function selectOptions(state: Snapshot, projectId: string, options: NonNullable<FieldSpec["options"]>): { value: string; label: string }[] {
  const owner = state.owner;
  switch (options) {
    case "root_handles": return (owner?.root_handles ?? []).map(value => ({ value, label: value }));
    case "source_handles": return (owner?.source_handles ?? []).map(value => ({ value, label: value }));
    case "destination_handles": return (owner?.destination_handles ?? []).map(value => ({ value, label: value }));
    case "backup_handles": return (owner?.backup_handles ?? []).map(value => ({ value, label: value }));
    case "replica_handles": return (owner?.replica_handles ?? []).map(capability => ({ value: capability.handle, label: `${capability.label} · ${capability.identity}` }));
    case "replicas": return (owner?.replicas ?? []).filter(replica => replica.project_id === projectId).map(replica => ({ value: replica.id, label: `${replica.label ?? replica.id} · ${replica.state}` }));
    case "grants": return (state.grants ?? []).map(grant => ({ value: String(grant.grant_id), label: `${String(grant.grant_id).slice(0, 8)} · ${Array.isArray(grant.rights) ? grant.rights.join(", ") : ""}` }));
    case "candidates": return (state.candidates ?? []).map(candidate => ({ value: String(candidate.id ?? candidate.candidate_id ?? ""), label: String(candidate.id ?? candidate.candidate_id ?? "") }));
    case "restore_mode": return [{ value: "lossless", label: "lossless" }, { value: "lossy", label: "lossy" }];
    case "maintenance_kind": return [{ value: "gc", label: "gc" }, { value: "purge", label: "purge" }, { value: "legacy_upgrade", label: "legacy_upgrade" }];
  }
}

/** A minimal inert dump of a raw result, behind a disclosure. */
function ResultDump({ value, t }: { value: Fields | undefined; t: (key: LocaleKey) => string }): ReactNode {
  if (value === undefined) return null;
  return (
    <Disclosure summary={t("detail")}>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </Disclosure>
  );
}

/** The receipt after a settled write. "Committed" is literal for a committing action. */
function Receipt({ state, t }: { state: Snapshot; t: (key: LocaleKey) => string }): ReactNode {
  const outcome = state.outcome;
  if (outcome === undefined) return null;
  const result = state.result;
  const operationId = text(result?.operation_id);
  const sequence = text(result?.sequence);
  if (outcome.kind === "committed") {
    return (
      <section className="ensemble-card" role="status" aria-label={t("saved")}>
        <h3>{t("saved")}</h3>
        <DefinitionList items={[
          { term: t("revision"), description: <code>{outcome.revision}</code> },
          ...(operationId !== undefined ? [{ term: t("operationId"), description: <code>{operationId}</code> }] : []),
          ...(sequence !== undefined ? [{ term: t("sequence"), description: <code>{sequence}</code> }] : []),
        ]} />
        <ResultDump value={result} t={t} />
      </section>
    );
  }
  // A non-committing action recorded its own payload; the word "Committed" does not apply.
  return (
    <section className="ensemble-card" role="status">
      <h3>{t(outcome.action)} · {t("actionsRecorded")}</h3>
      <ResultDump value={result} t={t} />
    </section>
  );
}

/** The one field renderer for a spec. */
function SpecField({ spec, value, onChange, error, state, projectId, t }: {
  readonly spec: FieldSpec;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error: LocaleKey | undefined;
  readonly state: Snapshot;
  readonly projectId: string;
  readonly t: (key: LocaleKey) => string;
}): ReactNode {
  const errorText = error === undefined ? undefined : t(error);
  const help = spec.help === undefined ? undefined : t(spec.help);
  const owner = state.owner;
  const errorNode = errorText !== undefined ? <span className="ens-field__error">{errorText}</span> : null;

  // Structured controls carry their own legend/label, so they are not double-labelled; only
  // their per-field error is appended. Simple kinds get the full `Field` (label + help +
  // error + aria wiring) so the error sits next to the offending control.
  switch (spec.kind) {
    case "rights": return <><RightsGroupControl name={spec.name} value={value} onChange={onChange} t={t} variant="grant" />{errorNode}</>;
    case "delegable": return <><RightsGroupControl name={spec.name} value={value} onChange={onChange} t={t} variant="delegable" />{errorNode}</>;
    case "scope":
      // The `Field` label is the scope's accessible name; the select reuses its id.
      return (
        <Field label={t(spec.label)} required={spec.required} help={help} error={errorText}>
          {aria => <ScopeControl name={spec.name} value={value} onChange={onChange} t={t} aria={aria} />}
        </Field>
      );
    case "subject":
      // The `Field` label is the subject's accessible name; the select reuses its id.
      return (
        <Field label={t(spec.label)} required={spec.required} help={help} error={errorText}>
          {aria => <SubjectControl name={spec.name} value={value} onChange={onChange} t={t} owner={owner} aria={aria} />}
        </Field>
      );
    case "limits": return <><LimitsControl value={value} onChange={onChange} t={t} /><AdvancedJsonControl name={spec.name} value={value} onChange={onChange} t={t} />{errorNode}</>;
    case "grants": return <><OwnerGrantControl owner={owner?.current_owner} value={value} onChange={onChange} t={t} /><AdvancedJsonControl name={spec.name} value={value} onChange={onChange} t={t} />{errorNode}</>;
    case "source": {
      const seam = deploymentSourceWorld(owner);
      const workspaces = state.workspaces ?? { available: false, choices: [] };
      return <><SourceControl name={spec.name} value={value} onChange={onChange} t={t} world={seam.available ? seam.sourceWorld : undefined} worldReason={seam.available ? undefined : seam.reason} choices={workspaces.choices} workspaceReason={workspaces.available ? undefined : t("workspaceUnavailable")} />{errorNode}</>;
    }
    case "selection": return <><SelectionControl name={spec.name} value={value} onChange={onChange} t={t} />{errorNode}</>;
  }

  // Simple kinds: a real labelled Field with aria wiring.
  const render = (aria: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }): ReactNode => {
    switch (spec.kind) {
      case "text": return <Input {...aria} name={spec.name} value={value} onChange={event => onChange(event.target.value)} />;
      case "number": return <Input {...aria} name={spec.name} type="number" min={1} value={value} onChange={event => onChange(event.target.value)} />;
      case "textarea": return <Textarea {...aria} name={spec.name} value={value} onChange={event => onChange(event.target.value)} />;
      case "select": {
        const options = selectOptions(state, projectId, spec.options!);
        return (
          <Select {...aria} name={spec.name} value={value} onChange={event => onChange(event.target.value)}>
            <option value="">—</option>
            {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>
        );
      }
      case "textlist": return <TextListControl name={spec.name} value={value} onChange={onChange} format={spec.format === "json" ? "json" : "list"} t={t} />;
      case "approval": return <ApprovalControl name={spec.name} value={value} onChange={onChange} t={t} />;
      case "json": return <AdvancedJsonControl name={spec.name} value={value} onChange={onChange} t={t} />;
      default: return null;
    }
  };
  return (
    <Field label={t(spec.label)} required={spec.required} help={help} error={errorText}>
      {render}
    </Field>
  );
}

/** The surface. `projectId === ""` is the bootstrap (unbound) profile. */
export function ActionsView(props: SegmentViewProps): ReactNode {
  const { t, state, controller, projectId, openSegment } = props;
  const bound = projectId !== "";
  const owner: OwnerContext | undefined = state.owner;
  const canInitialize = owner?.capabilities.includes("initialize") === true;

  // Bootstrap is fixed to initialize; the bound sheet opens on grant.
  const [action, setAction] = useState<ManagementAction>(bound ? "grant" : "initialize");
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, LocaleKey>>>({});
  const [valuesAtPreview, setValuesAtPreview] = useState<Readonly<Record<string, string | undefined>> | undefined>(undefined);
  const [submittedAction, setSubmittedAction] = useState<ManagementAction | undefined>(undefined);
  const exitedAfterBind = useRef(false);

  // A new project (or a flip between bootstrap and bound) is a fresh form: reset the action to
  // the profile's default and drop the previous values/preview. `useState`'s initialiser is
  // mount-only, so without this a live project change would keep a stale action on screen.
  useEffect(() => {
    setAction(bound ? "grant" : "initialize");
    setValues({});
    setFieldErrors({});
    setValuesAtPreview(undefined);
    controller.cancelPreview();
  }, [bound, projectId, controller]);

  // Revoke needs the archive's own grant list; load it once per project/epoch.
  useEffect(() => {
    if (bound && action === "revoke" && state.connected && state.grants === undefined) void controller.grants();
  }, [bound, action, state.connected, state.grants, state.selected?.authorization_epoch, controller]);

  // Leave the sheet for the ledger after a committing bind/initialize/rebind settles.
  useEffect(() => {
    if (exitedAfterBind.current) return;
    if (submittedAction !== undefined && state.submitting === false && state.outcome?.kind === "committed" && ["initialize", "bind", "rebind"].includes(submittedAction)) {
      exitedAfterBind.current = true;
      openSegment("work");
    }
  }, [submittedAction, state.submitting, state.outcome, openSegment]);

  const effective = effectiveValues(action, values, { owner, readRevision: state.selected?.read_revision });
  const stringValues = Object.fromEntries(specFor(action).map(spec => [spec.name, effective[spec.name] ?? ""])) as Record<string, string>;

  // Dirty = the canonical values changed since the frozen preview.
  const dirty = state.preview !== undefined && valuesAtPreview !== undefined
    && JSON.stringify(effective) !== JSON.stringify(valuesAtPreview);
  const preview = state.preview;

  const blockedByUncertainty = state.uncertain_operation !== undefined;
  const canManage = controller.canManage(action);
  const localError = state.status === "ready" && state.error !== undefined ? state.error : undefined;
  // A reviewed write is pinned to the snapshot it was prepared against. When the watch
  // delivers `newer_revision`, the pinned payload is now stale: `controller.submit()` would
  // send `expected_revision = preview.revision` into a guaranteed Host `revision_conflict`.
  // We keep the frozen review visible (it is evidence of what was reviewed) but make it
  // non-submittable until the operator re-reviews against the new head. We do NOT force
  // `cancelPreview()`: silently discarding a reviewed payload is a destructive act, and the
  // review panel stays readable while its own submit button explains why it is disabled.
  const stalePreview = preview !== undefined && state.newer_revision !== undefined;

  const setValue = (name: string, value: string): void => {
    setValues(prev => ({ ...prev, [name]: value }));
    setFieldErrors(prev => { if (prev[name] === undefined) return prev; const next = { ...prev }; delete next[name]; return next; });
  };

  const review = (): void => {
    const specs = specFor(action);
    const errors: Record<string, LocaleKey> = {};
    for (const spec of specs) {
      const verdict = fieldError(spec, effective[spec.name]);
      if (verdict !== undefined) errors[spec.name] = verdict;
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    try {
      controller.prepare(action, formPayload(action, stringValues));
      setValuesAtPreview(effective);
    } catch (error) {
      const name = (error as Error).message;
      setFieldErrors({ [name]: "actionsRequired" });
    }
  };

  const submit = (): void => {
    setSubmittedAction(action);
    void controller.submit();
  };

  const reviewDisabledReason = blockedByUncertainty ? t("receipt") : state.submitting ? t("actionsSubmitting") : !canManage ? t("forbidden") : undefined;
  // A stale preview is the strongest non-uncertainty block: the snapshot the review was pinned
  // to has moved, so submitting is a guaranteed Host `revision_conflict`. Order matters: stale
  // outranks `dirty` and `submitting`, and both stay behind `blockedByUncertainty` (the
  // ambiguous write is the only state with a single recovery action, `receipt()`).
  const submitDisabledReason = blockedByUncertainty ? t("receipt")
    : state.submitting ? t("actionsSubmitting")
    : stalePreview ? t("actionsStaleReview")
    : preview === undefined ? t("actionsReviewFirst")
    : dirty ? t("actionsChangedSinceReview")
    : !canManage ? t("forbidden") : undefined;

  const specs = specFor(action);
  const boundRevision = bound
    ? `${t("actionsBoundTo")} ${state.selected !== undefined ? `${shortHex(state.selected.read_revision)} · ${t("epoch")} ${state.selected.authorization_epoch}` : "—"}`
    : t("actionsNewBinding");

  const formColumn = (
    <div className="ensemble-form">
      <div className="ens-toolbar">
        <StatusPill tone={blockedByUncertainty ? "warn" : dirty ? "warn" : preview !== undefined ? "ok" : "neutral"}>
          {blockedByUncertainty ? t("stateUncertainTitle") : dirty ? t("actionsDirty") : preview !== undefined ? t("actionsReviewed") : t("actionsReady")}
        </StatusPill>
        <span className="ensemble-muted">{boundRevision}</span>
      </div>

      {bound && (
        <Field label={t("action")}>
          {aria => (
            <Select {...aria} name="action" value={action} onChange={event => {
              const next = event.target.value as ManagementAction;
              setAction(next); setValues({}); setFieldErrors({}); setValuesAtPreview(undefined); controller.cancelPreview();
            }}>
              <optgroup label={t("accessActionsLabel")}>
                {BOUND_ACCESS.map(item => <option key={item} value={item}>{actionLabel(item, t)}</option>)}
              </optgroup>
              <optgroup label={t("maintenanceActionsLabel")}>
                {maintenanceActions.map(item => <option key={item} value={item}>{actionLabel(item, t)}</option>)}
              </optgroup>
            </Select>
          )}
        </Field>
      )}

      <fieldset disabled={blockedByUncertainty || state.submitting || !canManage}>
        <legend className="ens-vh">{bound ? actionLabel(action, t) : t("bootstrapTitle")}</legend>
        {specs.map(spec => (
          <SpecField
            key={spec.name}
            spec={spec}
            value={effective[spec.name] ?? ""}
            onChange={value => setValue(spec.name, value)}
            error={fieldErrors[spec.name]}
            state={state}
            projectId={projectId}
            t={t}
          />
        ))}
      </fieldset>

      {blockedByUncertainty ? (
        <div className="ens-toolbar">
          <span className="ensemble-muted">{t("stateUncertainBody")}</span>
          <Button variant="primary" busy={state.recovery === "revalidating"} onClick={() => { void controller.receipt(); }}>{t("receipt")}</Button>
        </div>
      ) : (
        <div className="ens-toolbar">
          {preview === undefined ? (
            <Button variant="primary" disabled={reviewDisabledReason !== undefined} disabledReason={reviewDisabledReason} onClick={review}>{t("prepare")}</Button>
          ) : (
            <Button variant="primary" disabled={submitDisabledReason !== undefined} disabledReason={submitDisabledReason} busy={state.submitting} onClick={submit}>{t("confirm")}</Button>
          )}
          {reviewDisabledReason !== undefined && preview === undefined && <span className="ensemble-muted">{reviewDisabledReason}</span>}
          {submitDisabledReason !== undefined && preview !== undefined && <span className="ensemble-muted">{submitDisabledReason}</span>}
          {localError !== undefined && <span className="ens-field__error" role="alert">{localError.code}: {localError.message}</span>}
        </div>
      )}

      {state.outcome !== undefined && <Receipt state={state} t={t} />}
    </div>
  );

  const reviewPanel = preview === undefined ? null : (
    <aside className="ensemble-card ens-review-panel" role="region" aria-label={t("prepare")}>
      <h3>{t("prepare")}</h3>
      <DefinitionList items={[
        { term: t("action"), description: actionLabel(String(preview.request.action) as ManagementAction, t) },
        { term: t("project"), description: <code>{preview.project_id === "" ? t("actionsNewBinding") : preview.project_id}</code> },
        { term: t("snapshot"), description: <code>{preview.revision}</code> },
        { term: t("epoch"), description: String(preview.authorization_epoch) },
      ]} />
      <Disclosure summary={t("advancedJson")}>
        <pre>{JSON.stringify(preview.request, null, 2)}</pre>
      </Disclosure>
      <div className="ens-toolbar">
        <Button variant="ghost" onClick={() => controller.cancelPreview()}>{t("cancel")}</Button>
      </div>
    </aside>
  );

  // Environment preferences live at the TOP of the bound sheet, before the action picker: a
  // secondary capability, and one with its own ledger. It is mounted only when the project is
  // bound — on the bootstrap path there is no project, and the environment ledger is read
  // through a project's owner authority, so a section there could only guess.
  return (
    <>
      {bound ? <EnvironmentSection {...props} /> : null}
      <div className={preview !== undefined ? "ens-review-split" : undefined}>
        {!bound && !canInitialize ? (
          <p className="ensemble-muted">{t("stateUnboundOwnerBody")}</p>
        ) : preview !== undefined ? (
          <>
            {formColumn}
            {reviewPanel}
          </>
        ) : (
          formColumn
        )}
      </div>
    </>
  );
}
