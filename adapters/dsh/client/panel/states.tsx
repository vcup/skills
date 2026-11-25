/**
 * The full-pane states: the six session-project profiles, the bootstrap, and the one picker.
 *
 * Every variant here replaces the pane *body* (there is no ledger to show), which is what
 * separates them from the banners in `shell.tsx`: those sit over a functional pane where
 * records still exist (direction-c-tab.md §4). Each renders one name, one sentence and **one**
 * recovery action; none of them fabricates content it cannot derive.
 *
 * The copy is entirely `locales.ts`; this module has no English literal of its own.
 *
 * @module adapters/dsh/client/panel/states
 */
import type { ReactNode } from "react";
import type { Translate } from "../locales.ts";
import type { SessionProject, UnsupportedReason } from "../session-project.ts";
import type { WorkspaceRow } from "../session-project.ts";
import { Button, EmptyState } from "../ui/primitives.tsx";

/** What the pane can do about a state. One callback per legitimate recovery. */
export interface StateActions {
  /** Re-read the owner catalogue (unreachable, denied, ambiguous). */
  readonly refresh: () => void;
  /** Show the bootstrap surface (unbound, owner only). */
  readonly bootstrap: () => void;
  /** The session's workspace actually starts producing records — the docs action. */
  readonly howItStarts: () => void;
  /** Choose one of several projects claiming this workspace. */
  readonly choose: (projectId: string) => void;
}

/**
 * The no-session profile.
 *
 * A `session`-scoped tab always has an id, so this is the defensive branch for a provider that
 * hands one over without it. It is not reachable through a user action, so it offers no
 * recovery action rather than inventing one.
 * @param props - translator.
 * @returns the pane body.
 */
export function NoSessionState({ t }: { readonly t: Translate }): ReactNode {
  return (
    <div className="ens-shell-state">
      <EmptyState title={t("stateNoSessionTitle")}>{t("stateNoSessionBody")}</EmptyState>
    </div>
  );
}

/**
 * No native Workspace accounts for this session.
 *
 * The recovery is informational, not a control: Ensemble records are written by model tools
 * once the session belongs to a Workspace, and no button in this pane can change that. The
 * action opens the explanation instead of pretending to fix it.
 * @param props - translator, plus the explanation toggle.
 * @returns the pane body.
 */
export function NoWorkspaceState({ t, actions, explain }: { readonly t: Translate; readonly actions: StateActions; readonly explain: boolean }): ReactNode {
  return (
    <div className="ens-shell-state">
      <div className="ens-shell-card">
        <h2>{t("stateNoWorkspaceTitle")}</h2>
        <p>{t("stateNoWorkspaceBody")}</p>
        {explain ? <p className="ensemble-muted">{t("stateNoWorkspaceHint")}</p> : null}
        <div className="ens-shell-actions">
          <Button variant="ghost" size="sm" onClick={actions.howItStarts}>{t("stateNoWorkspaceAction")}</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * No archive project is bound to this session's workspace.
 *
 * The owner path is the bootstrap (direction-c-tab.md §5); a non-owner sees the same name and
 * sentence with the owner-only recovery, because telling them to bind would be telling them to
 * do something the archive refuses.
 * @param props - translator, whether the session holds owner capability, actions.
 * @returns the pane body.
 */
export function UnboundState({ t, owner, actions }: { readonly t: Translate; readonly owner: boolean; readonly actions: StateActions }): ReactNode {
  return (
    <div className="ens-shell-state">
      <div className="ens-shell-card">
        <h2>{owner ? t("bootstrapTitle") : t("stateUnboundTitle")}</h2>
        <p>{owner ? t("bootstrapSubline") : t("stateUnboundBody")}</p>
        {!owner ? <p className="ensemble-muted">{t("stateUnboundOwnerBody")}</p> : null}
        <div className="ens-shell-actions">
          {owner
            ? <Button variant="primary" size="sm" onClick={actions.bootstrap}>{t("bindProject")}</Button>
            : <Button variant="secondary" size="sm" onClick={actions.refresh}>{t("refresh")}</Button>}
        </div>
      </div>
    </div>
  );
}

/**
 * This Host cannot say which project belongs to the workspace — and *why* it cannot.
 *
 * One card, four causes, and the cause is not decoration: "a project has several active
 * bindings and the wire does not say which" (`unattributable-candidate`) calls for an owner to
 * look at that project, while `host-cannot-say` calls for a newer Host. The reason rides on the
 * card as `data-reason` so it is inspectable without a build that renders extra copy, and the
 * sentence the shell has for the common cause (`stateUnsupportedBody`) is what a reader sees.
 * Recovery is a catalogue re-read: a newer Host, or an owner's rebind, appears without a reload.
 * @param props - translator, the cause, and actions.
 * @returns the pane body.
 */
export function UnsupportedState({ t, reason, actions }: { readonly t: Translate; readonly reason: UnsupportedReason; readonly actions: StateActions }): ReactNode {
  return (
    <div className="ens-shell-state" data-reason={reason}>
      <div className="ens-shell-card">
        <h2>{t("stateUnsupportedTitle")}</h2>
        <p>{t("stateUnsupportedBody")}</p>
        <div className="ens-shell-actions">
          <Button variant="secondary" size="sm" onClick={actions.refresh}>{t("refresh")}</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * More than one project claims this workspace — the only legitimate picker in the product.
 *
 * A real `fieldset` of native radios: exactly one value, arrow keys for free, and no
 * `role="listbox"` contract to implement by hand. The choice is a local decision that selects
 * an existing project; it never writes.
 * @param props - translator, candidate ids, current selection, actions.
 * @returns the pane body.
 */
export function AmbiguousState({ t, projectIds, selected, actions }: {
  readonly t: Translate;
  readonly projectIds: readonly string[];
  readonly selected: string | undefined;
  readonly actions: StateActions;
}): ReactNode {
  return (
    <div className="ens-shell-state">
      <div className="ens-shell-card">
        <h2>{t("stateAmbiguousTitle")}</h2>
        <p>{t("stateAmbiguousBody")}</p>
        <fieldset className="ens-shell-choice">
          <legend>{t("project")}</legend>
          {projectIds.map(id => (
            <label key={id}>
              <input type="radio" name="ensemble-ambiguous-project" value={id} checked={selected === id} onChange={() => actions.choose(id)} />
              <code>{id}</code>
            </label>
          ))}
        </fieldset>
        <div className="ens-shell-actions">
          <Button
            variant="primary"
            size="sm"
            disabled={selected === undefined}
            disabledReason={t("stateAmbiguousBody")}
            onClick={() => { if (selected !== undefined) actions.choose(selected); }}
          >
            {t("useProject")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * The bootstrap screen: what will be bound, stated only from facts that exist.
 *
 * What is deliberately absent, because this pane cannot derive it: the archive project's id
 * (the binding operation mints it), the initial grants (the owner surface collects them), and
 * the defaulted project name (the workspace title is a *name*, not a bindable identity, and
 * pre-filling a field the owner surface owns would be a second source of truth). The card says
 * so in one line instead of showing plausible-looking blanks.
 * @param props - translator, the workspace row the binding will name, the owner-surface slot.
 * @returns the pane body.
 */
export function BootstrapState({ t, workspace, ownerSurface }: {
  readonly t: Translate;
  readonly workspace: WorkspaceRow | undefined;
  readonly ownerSurface: ReactNode | undefined;
}): ReactNode {
  return (
    <div className="ens-shell-state">
      <div className="ens-shell-card">
        <h2>{t("bootstrapTitle")}</h2>
        <p>{t("bootstrapSubline")}</p>
        <dl className="ens-shell-facts">
          <dt>{t("bootstrapWorkspace")}</dt>
          <dd>{workspace?.title ?? "—"}</dd>
          <dt>{t("workspaceRef")}</dt>
          <dd><code>{workspace?.workspaceId ?? "—"}</code></dd>
          <dt>{t("bootstrapWorkspacePath")}</dt>
          <dd><code>{workspace?.path ?? "—"}</code></dd>
        </dl>
        <p className="ensemble-muted">{t("bootstrapMissingFacts")}</p>
        {ownerSurface ?? <p className="ensemble-muted" data-owner-surface="absent">{t("bootstrapSurfaceMissing")}</p>}
      </div>
    </div>
  );
}

/**
 * Route one derived profile to its body.
 *
 * `bound` is the only case with a ledger, so it returns `undefined` and the shell renders the
 * master/inspector pair instead. Every other variant is a full-pane state.
 * @param props - the derived profile and everything the variants need.
 * @returns the pane body, or undefined when the profile is `bound`.
 */
export interface StateBodyProps {
  readonly project: SessionProject;
  readonly t: Translate;
  readonly actions: StateActions;
  readonly owner: boolean;
  readonly workspace: WorkspaceRow | undefined;
  readonly ownerSurface: ReactNode | undefined;
  readonly explain: boolean;
  readonly selected: string | undefined;
  readonly bootstrap: boolean;
}

/**
 * Which full-pane state, if any, replaces the pane body for this project profile.
 *
 * Two functions on purpose, and the split is a correctness rule rather than taste:
 * `paneState` answers "is there a state at all" purely (the shell needs that answer to decide
 * its split/grid before it renders anything), and `StateBody` is the component that renders it.
 * The shell must mount `StateBody` as an ELEMENT — calling it would put a second component's
 * hooks into the shell's own sequence.
 * @param props - the resolved profile plus the callbacks the state cards offer.
 * @returns the state's kind, or undefined when the pane shows its normal body.
 */
export function paneState(project: SessionProject): SessionProject["kind"] | undefined {
  return project.kind === "bound" ? undefined : project.kind;
}

export function StateBody(props: StateBodyProps): ReactNode | undefined {
  const { project, t, actions, owner, workspace, ownerSurface, explain, selected, bootstrap } = props;
  switch (project.kind) {
    case "no-session": return <NoSessionState t={t} />;
    case "no-workspace": return <NoWorkspaceState t={t} actions={actions} explain={explain} />;
    case "unbound": return bootstrap
      ? <BootstrapState t={t} workspace={workspace} ownerSurface={ownerSurface} />
      : <UnboundState t={t} owner={owner} actions={actions} />;
    case "unsupported": return <UnsupportedState t={t} reason={project.reason} actions={actions} />;
    case "ambiguous": return <AmbiguousState t={t} projectIds={project.projectIds} selected={selected} actions={actions} />;
    case "bound": return undefined;
  }
}
