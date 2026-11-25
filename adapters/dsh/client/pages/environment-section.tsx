/**
 * Environment preferences — the owner sheet's second, separately-revisioned ledger.
 *
 * WHY THIS IS ITS OWN SECTION: the archive keeps desired preferences and their native
 * application on a **ledger of their own**. Its revisions are not the project's snapshot
 * revisions, and mixing the two is the one mistake this domain cannot afford: an apply sent
 * with the project's revision is refused, and a *save* is never an apply — telling an owner
 * that native Settings changed when only the desired preferences were written is exactly the
 * dishonesty this pane exists to remove.
 *
 * So every revision here is read from `snapshot.environment` (`read_revision` is the ledger
 * commit that the read observed; `desired_revision` is the commit that saved the preferences)
 * and handed back to the controller unchanged. The four calls wired are the controller's own
 * `EnvironmentActions`:
 *   - `readEnvironment()`                                   → `environment_read`
 *   - `readEnvironment({action:"environment_preview", …})`   → `environment_preview`
 *   - `prepareEnvironment(request)`                          → `environment_set` / `environment_apply` / `environment_reconcile`
 *   - `submitEnvironment()` / `cancelEnvironment()`          → the reviewed write, or its cancellation
 *
 * The review → submit → receipt discipline is the project actions' own, reused rather than
 * re-implemented: `prepareEnvironment` freezes a request into `environmentPending`,
 * `submitEnvironment` re-checks the expected revision against the ledger, and
 * `environmentUncertain` blocks further environment writes until the ledger settles — under
 * which this section offers exactly one action, the reconcile, and no second submit.
 *
 * @module adapters/dsh/client/pages/environment-section
 */
import { useEffect, useState, type ReactNode } from "react";
import type { Snapshot } from "../controller.ts";
import type { SegmentViewProps } from "../workspace.tsx";
import type { Translate } from "../locales.ts";
import { record, text, type Fields, type Json } from "../protocol.ts";
import { Banner, Button, CheckboxGroup, DefinitionList, Disclosure, EmptyState, Field, Mono, StatusPill, Textarea } from "../ui/primitives.tsx";

/** What the Host's environment ledger lets this section say. */
export type EnvironmentShape =
  /** Nothing has been read yet: no revision, so no honest state and no write. */
  | "unread"
  /** The Host answered without the two revisions — it does not report environment preferences. */
  | "unsupported"
  /** Both revisions are present; desired, applied and preview can all be stated. */
  | "supported";

/**
 * Classify the environment ledger from the snapshot alone.
 *
 * Deliberately a pure function of `state.environment` — not of "busy", not of a local flag —
 * because "not read yet" and "this Host does not report preferences" have different remedies
 * (one is a read, the other is nothing), and a section that guessed would offer a button that
 * can only fail.
 * @param state - the controller's published snapshot.
 * @returns the shape.
 */
export function environmentShape(state: Snapshot): EnvironmentShape {
  const environment = state.environment;
  if (environment === undefined) return "unread";
  return text(environment.read_revision) === undefined || text(environment.desired_revision) === undefined ? "unsupported" : "supported";
}

/**
 * The closed-record subset of a `Json` value.
 * @param value - a wire value.
 * @returns the objects it holds, in order.
 */
export function fieldRecords(value: Json | undefined): readonly Fields[] {
  return Array.isArray(value) ? (value.filter(item => record(item)) as unknown as readonly Fields[]) : [];
}

/**
 * The string subset of a `Json` value.
 * @param value - a wire value.
 * @returns the strings it holds, in order.
 */
export function fieldStrings(value: Json | undefined): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** The pill tone for one native target's own reported status. Text always accompanies it. */
export function applyTone(status: string | undefined): "ok" | "danger" | "warn" | "info" | "neutral" {
  switch (status) {
    case "applied": return "ok";
    case "failed": return "danger";
    case "unknown": return "warn";
    case "pending": return "info";
    default: return "neutral";
  }
}

/**
 * The newest recorded application that still has a target in `pending` or `unknown`.
 *
 * This is the recovery pointer. Under `environmentUncertain` the controller permits exactly
 * one environment write — `environment_reconcile` (controller.ts:1042) — and that request
 * addresses an application by its operation id, so the section must name one from the ledger
 * rather than invent it. No unsettled application means the honest next step is the read.
 * @param applications - the ledger's recorded applications.
 * @returns the application, or undefined when every target is settled.
 */
export function unsettledApplication(applications: readonly Fields[]): Fields | undefined {
  for (let index = applications.length - 1; index >= 0; index -= 1) {
    const application = applications[index];
    if (application === undefined) continue;
    if (fieldRecords(application.targets).some(target => ["pending", "unknown"].includes(text(target.status) ?? ""))) return application;
  }
  return undefined;
}

/** An integer from a wire value, or undefined. */
function integer(value: Json | undefined): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : undefined;
}

/** One native target's revision pair, as the ledger reports it. Never a guess. */
function TargetRevisions({ target, t }: { readonly target: Fields; readonly t: Translate }): ReactNode {
  const expected = integer(target.expected_native_revision);
  const observed = integer(target.observed_native_revision);
  return (
    <span className="ens-env-target-rev">
      {t("nativeRevision")} <code>{expected ?? "—"}</code>
      {observed !== undefined && observed !== expected ? <> · {t("envObservedRevision")} <code>{observed}</code></> : null}
    </span>
  );
}

/**
 * The section. Rendered at the top of the bound owner sheet; it derives everything from the
 * snapshot and calls only the four environment actions.
 * @param props - the same `SegmentViewProps` the owner surface receives.
 * @returns the section.
 */
export function EnvironmentSection({ t, state, controller }: SegmentViewProps): ReactNode {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const [draftError, setDraftError] = useState<string | undefined>(undefined);
  const [targets, setTargets] = useState<readonly string[]>([]);

  const environment = state.environment;
  const shape = environmentShape(state);
  const readRevision = text(environment?.read_revision);
  const desiredRevision = text(environment?.desired_revision);
  const preferences = environment?.preferences;
  const saved: Fields | undefined = record(preferences) ? (preferences as Fields) : undefined;
  const nativeTargets = fieldStrings(environment?.native_targets);
  const applications = fieldRecords(environment?.applications);
  const nativeEffect = text(environment?.native_effect);
  const preview = state.environmentPreview;
  const pending = state.environmentPending;
  const receipt = state.environmentResult;
  const uncertain = state.environmentUncertain;
  const busy = state.environmentBusy === true;

  // A settled save republishes the ledger; the draft follows it, or the textarea would keep
  // showing the values the owner just replaced.
  useEffect(() => { setDraft(undefined); setDraftError(undefined); }, [desiredRevision]);

  const draftValue = draft ?? JSON.stringify(saved ?? { roles: [] }, null, 2);
  const previewDesired = text(preview?.desired_revision);
  const previewTargets = fieldRecords(preview?.targets);
  const unsettled = unsettledApplication(applications);
  const blocked = uncertain !== undefined;

  const pendingAction = text(pending?.action);
  const pendingExpected = text(pending?.expected_revision);
  const pendingOperation = text(pending?.operation_id);
  const reconcilePending = pendingAction === "environment_reconcile";
  const pendingStale = pending !== undefined && pendingExpected !== (readRevision ?? "absent");

  const offlineReason = !state.connected ? t("envOffline") : state.owner === undefined ? t("forbidden") : undefined;
  const readReason = busy ? t("envBusy") : offlineReason;
  const writeReason = busy ? t("envBusy") : offlineReason ?? (shape !== "supported" ? t("envReadFirst") : undefined);
  const previewReason = writeReason ?? (desiredRevision === undefined ? t("envReadFirst") : targets.length === 0 ? t("envSelectTargets") : undefined);
  const previewStale = previewDesired !== undefined && desiredRevision !== undefined && previewDesired !== desiredRevision;
  const applyReason = writeReason ?? (previewDesired === undefined || previewTargets.length === 0 ? t("envPreviewFirst") : previewStale ? t("envPreviewStale") : undefined);

  const reviewSave = (): void => {
    let parsed: unknown;
    try { parsed = JSON.parse(draftValue); } catch (error) { setDraftError((error as Error).message); return; }
    if (!record(parsed) || !Array.isArray((parsed as Record<string, unknown>).roles)) { setDraftError(t("envPreferencesShape")); return; }
    setDraftError(undefined);
    controller.prepareEnvironment({ action: "environment_set", preferences: parsed as Json });
  };

  const reviewApply = (): void => {
    if (previewDesired === undefined) return;
    const reviewed = previewTargets.flatMap(target => {
      const targetId = text(target.target_id);
      const expected = integer(target.expected_native_revision);
      return targetId !== undefined && expected !== undefined ? [{ target_id: targetId, expected_native_revision: expected }] : [];
    });
    if (reviewed.length === 0) return;
    // No `project_id`: this is the environment ledger, and the Host refuses a project revision here.
    controller.prepareEnvironment({ action: "environment_apply", desired_revision: previewDesired, targets: reviewed });
  };

  const reviewReconcile = (): void => {
    const operationId = text(unsettled?.operation_id);
    if (operationId === undefined) return;
    controller.prepareEnvironment({ action: "environment_reconcile", application_id: operationId });
  };

  const readAction = (variant: "primary" | "secondary" | "ghost"): ReactNode => (
    <Button
      variant={variant}
      size="sm"
      busy={busy}
      disabled={readReason !== undefined}
      disabledReason={readReason}
      onClick={() => { void controller.readEnvironment(); }}
    >
      {t("environment_read")}
    </Button>
  );

  // Under `environmentUncertain` the controller allows exactly one environment write, so the
  // banner carries exactly one action and every other control is gone.
  const recoveryAction = (
    <Button
      variant="primary"
      size="sm"
      busy={busy}
      disabled={busy || !state.connected}
      disabledReason={busy ? t("envBusy") : !state.connected ? t("envOffline") : undefined}
      onClick={reconcilePending ? () => { void controller.submitEnvironment(); } : unsettled !== undefined ? reviewReconcile : () => { void controller.readEnvironment(); }}
    >
      {reconcilePending ? t("envSubmitReview") : unsettled !== undefined ? t("envUncertainReconcile") : t("envUncertainRead")}
    </Button>
  );

  const desiredPanel = (
    <section className="ens-env-panel ens-env-panel--desired" aria-label={t("savedPreferences")}>
      <h4 className="ens-env-panel-title">{t("savedPreferences")}</h4>
      <p className="ens-env-rev">
        <span className="ens-env-rev-key">{t("desired")}</span>
        {desiredRevision === undefined ? <span>—</span> : <Mono value={desiredRevision} label={t("copyValue")} copiedLabel={t("copiedValue")} wrap />}
      </p>
      {saved === undefined ? <p className="ens-page-note">{t("envNoPreferences")}</p> : <pre className="ens-env-pre">{JSON.stringify(saved, null, 2)}</pre>}
      <p className="ens-page-note">{t("envSavedNotApplied")}</p>
    </section>
  );

  const appliedPanel = (
    <section className="ens-env-panel ens-env-panel--applied" aria-label={t("envAppliedHeading")}>
      <h4 className="ens-env-panel-title">{t("envAppliedHeading")}</h4>
      <p className="ens-env-rev">
        <span className="ens-env-rev-key">{t("envLedgerRevision")}</span>
        {readRevision === undefined ? <span>—</span> : <Mono value={readRevision} label={t("copyValue")} copiedLabel={t("copiedValue")} wrap />}
      </p>
      {nativeEffect !== undefined && nativeEffect !== "" ? <p className="ens-page-note">{nativeEffect}</p> : null}
      {applications.length === 0 ? <p className="ens-page-note">{t("envNoApplications")}</p> : (
        <div className="ens-env-applications">
          {applications.slice(-3).reverse().map((application, index) => {
            const operationId = text(application.operation_id);
            const applicationDesired = text(application.desired_revision);
            return (
              <article className="ens-env-application" key={operationId ?? String(index)}>
                <p className="ens-env-rev">
                  <span className="ens-env-rev-key">{t("operationId")}</span>
                  <code>{operationId ?? "—"}</code>
                  <span className="ens-env-rev-key">{t("desired")}</span>
                  <code>{applicationDesired ?? "—"}</code>
                </p>
                <div className="ens-env-targets">
                  {fieldRecords(application.targets).map((target, targetIndex) => {
                    const status = text(target.status);
                    return (
                      <div className="ens-env-target" key={text(target.target_id) ?? String(targetIndex)}>
                        <span className="ens-env-target-name">{text(target.target_id) ?? "—"}</span>
                        <StatusPill tone={applyTone(status)}>{status ?? "—"}</StatusPill>
                        <TargetRevisions target={target} t={t} />
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {applications.length > 3 ? <p className="ens-page-note">{t("envMoreApplications")}</p> : null}
      <p className="ens-page-note">{t("envApplyNote")}</p>
    </section>
  );

  const previewBlock = preview === undefined ? null : (
    <div className="ens-env-preview">
      <p className="ens-env-rev">
        <span className="ens-env-rev-key">{t("envPreviewHeading")}</span>
        {previewDesired === undefined ? <span>—</span> : <Mono value={previewDesired} label={t("copyValue")} copiedLabel={t("copiedValue")} wrap />}
      </p>
      <p className="ens-page-note">{t("envPreviewNote")}</p>
      <div className="ens-env-targets">
        {previewTargets.map((target, index) => (
          <div className="ens-env-target" key={text(target.target_id) ?? String(index)}>
            <span className="ens-env-target-name">{text(target.target_id) ?? "—"}</span>
            <StatusPill tone={target.changed === true ? "info" : "neutral"}>{target.changed === true ? t("envChanges") : t("envNoChanges")}</StatusPill>
            <TargetRevisions target={target} t={t} />
          </div>
        ))}
      </div>
      {previewStale ? <p className="ens-field__error" role="alert">{t("envPreviewStale")}</p> : null}
      <div className="ens-env-actions">
        <Button variant="primary" size="sm" disabled={applyReason !== undefined} disabledReason={applyReason} onClick={reviewApply}>
          {t("envReviewAction")}
        </Button>
      </div>
    </div>
  );

  const applyPanel = (
    <section className="ensemble-card ens-env-apply" aria-label={t("envApplyHeading")}>
      <h4 className="ens-env-panel-title">{t("envApplyHeading")}</h4>
      <p className="ens-page-note">{t("envApplyBound")}</p>
      {nativeTargets.length === 0 ? <p className="ens-page-note">{t("envNoTargets")}</p> : (
        <>
          <CheckboxGroup
            name="environment_targets"
            legend={t("envTargetsHeading")}
            caption={t("envTargetsHint")}
            options={nativeTargets.map(target => ({ value: target, label: target }))}
            value={targets}
            onChange={next => { setTargets(next); }}
          />
          <div className="ens-env-actions">
            <Button
              variant="secondary"
              size="sm"
              busy={busy}
              disabled={previewReason !== undefined}
              disabledReason={previewReason}
              onClick={() => {
                if (desiredRevision === undefined) return;
                void controller.readEnvironment({ action: "environment_preview", desired_revision: desiredRevision, target_ids: [...targets] });
              }}
            >
              {t("previewNative")}
            </Button>
          </div>
          {previewBlock}
        </>
      )}
    </section>
  );

  const savePanel = (
    <Disclosure summary={t("envSaveHeading")}>
      <div className="ens-env-save">
        <p className="ens-page-note">{t("envNotApplied")}</p>
        <Field label={t("preferences")} help={t("envPreferencesShape")} error={draftError}>
          {aria => (
            <Textarea
              {...aria}
              name="environment_preferences"
              value={draftValue}
              spellCheck={false}
              onChange={event => { setDraft(event.target.value); setDraftError(undefined); }}
            />
          )}
        </Field>
        <div className="ens-env-actions">
          <Button variant="primary" size="sm" busy={busy} disabled={writeReason !== undefined} disabledReason={writeReason} onClick={reviewSave}>
            {t("envReviewAction")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => { setDraft(undefined); setDraftError(undefined); }}>{t("useSaved")}</Button>
        </div>
      </div>
    </Disclosure>
  );

  const pendingPanel = pending === undefined ? null : (
    <section className="ensemble-card ens-env-review" role="region" aria-label={t("envReviewAction")}>
      <h4 className="ens-env-panel-title">
        {pendingAction === "environment_set" ? t("envReviewSave") : pendingAction === "environment_apply" ? t("envReviewApply") : pendingAction === "environment_reconcile" ? t("envReviewReconcile") : t("envReviewAction")}
      </h4>
      <DefinitionList items={[
        { term: t("action"), description: pendingAction ?? "—" },
        { term: t("expectedRevision"), description: pendingExpected === undefined ? <span>—</span> : <Mono value={pendingExpected} label={t("copyValue")} copiedLabel={t("copiedValue")} wrap /> },
        ...(pendingOperation !== undefined ? [{ term: t("operationId"), description: <code>{pendingOperation}</code> }] : []),
      ]} />
      {pendingAction === "environment_set" ? <pre className="ens-env-pre">{JSON.stringify(pending.preferences ?? {}, null, 2)}</pre> : null}
      {pendingAction === "environment_apply" ? (
        <div className="ens-env-targets">
          {fieldRecords(pending.targets).map((target, index) => (
            <div className="ens-env-target" key={text(target.target_id) ?? String(index)}>
              <span className="ens-env-target-name">{text(target.target_id) ?? "—"}</span>
              <TargetRevisions target={target} t={t} />
            </div>
          ))}
        </div>
      ) : null}
      <p className="ens-page-note">
        {pendingAction === "environment_set" ? t("envSavedNotApplied") : pendingAction === "environment_reconcile" ? t("envReconcileNote") : t("envApplyNote")}
      </p>
      {pendingStale ? <p className="ens-field__error" role="alert">{t("envStaleReview")}</p> : null}
      <div className="ens-env-actions">
        <Button
          variant="primary"
          busy={busy}
          disabled={busy || !state.connected || pendingStale}
          disabledReason={busy ? t("envBusy") : !state.connected ? t("envOffline") : pendingStale ? t("envStaleReview") : undefined}
          onClick={() => { void controller.submitEnvironment(); }}
        >
          {t("envSubmitReview")}
        </Button>
        <Button variant="ghost" onClick={() => { controller.cancelEnvironment(); }}>{t("cancel")}</Button>
      </div>
      <Disclosure summary={t("advancedJson")}>
        <pre className="ens-env-pre">{JSON.stringify(pending, null, 2)}</pre>
      </Disclosure>
    </section>
  );

  // The Host's receipt, named by what it actually committed. `inner.action` is the reducer's own
  // result tag (`set` / `begin_apply`), so a save and an apply can never share a heading — and a
  // save never borrows the apply's wording.
  const receiptPanel = receipt === undefined ? null : (() => {
    const inner = receipt.result;
    const innerAction = record(inner) ? text(inner.action) : undefined;
    const committed = text(receipt.committed_revision);
    const head = text(receipt.head_revision);
    const sequence = text(receipt.sequence);
    const heading = innerAction === "set" ? t("envReceiptSaved") : innerAction === "begin_apply" ? t("envReceiptApplied") : t("envReceiptCommitted");
    const body = innerAction === "set" ? t("envReceiptSavedBody") : innerAction === "begin_apply" ? t("envReceiptAppliedBody") : t("envReceiptCommittedBody");
    return (
      <section className="ensemble-card ens-env-receipt" role="status" aria-label={heading}>
        <h4 className="ens-env-panel-title">{heading}</h4>
        {/* Only what the Host's receipt states. It carries no operation id, and the
          * submitted one was cleared with the review — printing a remembered id here would be
          * this Client's claim, not the archive's. */}
        <DefinitionList items={[
          ...(committed !== undefined ? [{ term: t("envCommittedRevision"), description: <Mono value={committed} label={t("copyValue")} copiedLabel={t("copiedValue")} wrap /> }] : []),
          ...(head !== undefined ? [{ term: t("envLedgerHead"), description: <Mono value={head} label={t("copyValue")} copiedLabel={t("copiedValue")} wrap /> }] : []),
          ...(sequence !== undefined ? [{ term: t("sequence"), description: <code>{sequence}</code> }] : []),
        ]} />
        <p className="ens-page-note">{body}</p>
        <Disclosure summary={t("advancedJson")}>
          <pre className="ens-env-pre">{JSON.stringify(receipt, null, 2)}</pre>
        </Disclosure>
      </section>
    );
  })();

  return (
    <section className="ens-env" aria-label={t("envTitle")}>
      <div className="ens-env-head">
        <h3 className="ens-page-section">{t("envTitle")}</h3>
        <span className="ens-env-head-gap" />
        {blocked ? null : readAction(shape === "supported" ? "ghost" : "secondary")}
      </div>
      <p className="ens-page-note">{t("envIntro")}</p>
      {busy && !blocked ? <p className="ens-page-note" role="status">{t("envBusy")}</p> : null}

      {blocked ? (
        <Banner severity="warn" title={t("envUncertainTitle")} action={recoveryAction}>
          {t("envUncertainBody")}
        </Banner>
      ) : null}

      {shape === "unread" ? (
        <EmptyState title={t("envNotReadTitle")}>{t("envNotReadBody")}</EmptyState>
      ) : shape === "unsupported" ? (
        <>
          <EmptyState title={t("envUnsupportedTitle")}>{t("envUnsupportedBody")}</EmptyState>
          <Disclosure summary={t("detail")}>
            <pre className="ens-env-pre">{JSON.stringify(environment ?? {}, null, 2)}</pre>
          </Disclosure>
        </>
      ) : (
        <>
          <div className="ens-env-split">
            {desiredPanel}
            {appliedPanel}
          </div>
          {blocked ? null : (
            <>
              {applyPanel}
              {savePanel}
            </>
          )}
          {blocked && pending !== undefined && !reconcilePending ? <p className="ens-page-note">{t("envHeldReview")}</p> : null}
          {blocked && !reconcilePending ? null : pendingPanel}
          {receiptPanel}
        </>
      )}
    </section>
  );
}
