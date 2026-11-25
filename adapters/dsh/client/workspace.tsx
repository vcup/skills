/**
 * The Ensemble pane: the thin shell the page views render inside.
 *
 * One occurrence per session. The pane is a guest in the Host's conversation pane, so it draws
 * no app chrome: a 30px header (the *derived* project, never a picker), the 34px segment row
 * (Work | Materials | Learning | Audit), a banner slot, the body, and — only when a fact needs
 * saying — one compact status line. When the session's project is bound, connected and complete,
 * this component renders **no** banner and no project furniture beyond the header.
 *
 * Two contracts this file exists to keep:
 *
 * 1. **`useWorkspace(selector)`** — the hook shape the page views already consume. It is bound
 *    from the injected `hooks.workspace` source, so `WorkspaceProps` still carries
 *    `useWorkspace` and a page view needs no new plumbing.
 * 2. **Derivation on every render** — `resolveSessionProject` is re-run from the registry and
 *    catalogue snapshots, never cached. A cached resolution would keep showing a project after a
 *    rebind or an authority change, which is the failure mode this redesign is about
 *    (recon-session.md §5).
 *
 * What this file deliberately does *not* own: page content (`pages/*`, a sibling's work) and the
 * owner action forms (a sibling's work). Both arrive as injected values — `views` and
 * `ownerSurface` — so they can land without editing this file, and neither is faked when absent.
 *
 * @module adapters/dsh/client/workspace
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from "@deepseek-ai/dsh-client-ui-slots";
// Declares `conversation.view` in SlotMap (with its session-scope standard props) for this
// program. Type-only on purpose: the packer's runtime `external` list has no such module, so a
// value import would either pull the whole conversation bundle in or fail to resolve.
import type {} from "@deepseek-ai/dsh-client-ui-conversation/lib/types/client/index.d.ts";
// Declares the global slot props the page views consume (`useWorkspaces`), the same
// declaration-merge the shipped Workspace UI relies on.
import type {} from "@deepseek-ai/dsh-client-ui-workspace/client";
import type { OperationOutcome, Snapshot, View, WorkspaceController } from "./controller.ts";
import type { ProjectCard } from "./protocol.ts";
import type { EnvironmentActions } from "./environment.tsx";
import type { Translate } from "./locales.ts";
import { resolveSessionProject, retainChoice, workspaceOfSession, type ProjectCatalogue, type SessionProject, type WorkspaceRow, type WorkspaceSnapshot } from "./session-project.ts";
import type { WorkspaceChoice } from "./workspaces.ts";
import type { PaneSessions, RegistrySnapshot } from "./panel/session-source.ts";
import { ensureEnsembleStyle } from "./panel/style.ts";
import { paneBanners } from "./panel/banners.tsx";
import { StateBody, paneState, type StateActions } from "./panel/states.tsx";
import { Badge, Banner, Button, EmptyState, Mono, SegmentedControl, Sheet, Skeleton } from "./ui/primitives.tsx";
import { renderPreview, type PreviewLine } from "./preview.ts";

/** The last settled outcome, or undefined. Exported because page views render it. */
export const outcome = (state: Snapshot): OperationOutcome | undefined => state.outcome;

/**
 * The actions the pane receives.
 *
 * Every action a control calls must be listed here *and* in the `inject` thunk in
 * `index.tsx`: a missing entry is not a cosmetic type error, it means that control has no
 * wiring at all at runtime. `destinations`/`grants` are present for exactly that reason — the
 * replica picker and the revoke helper depend on them.
 */
export type WorkspaceActions = Pick<WorkspaceController, "approve" | "choose" | "select" | "navigate" | "refreshProjects" | "refreshView" | "read" | "canManage" | "prepare" | "cancelPreview" | "submit" | "receipt" | "readDestinations"> & EnvironmentActions & { readonly grants: () => Promise<void> };

/** The four list scopes the segment row switches between. Not the controller's seven views. */
export type Segment = "work" | "materials" | "learning" | "audit";

/** Which controller view each segment reads. Learning merges Reading + Lessons; Audit is History. */
const SEGMENT_VIEW: Readonly<Record<Segment, View>> = { work: "work", materials: "materials", learning: "reading", audit: "history" };

/**
 * One page view's inputs.
 *
 * `useWorkspace` is passed through so a view keeps the exact hook shape the previous
 * single-page render layer used; `state` is the snapshot the shell just rendered from, so a
 * view that already has it need not subscribe twice.
 */
export interface SegmentViewProps {
  readonly segment: Segment;
  readonly t: Translate;
  readonly state: Snapshot;
  readonly controller: WorkspaceActions;
  readonly useWorkspace: WorkspaceProps["useWorkspace"];
  /** The project this pane derived for the session — already the selected one. */
  readonly projectId: string;
  /** Switch the pane's segment (e.g. a record's "Open history" jumps to Audit). */
  readonly openSegment: (segment: Segment) => void;
}

/** A page view for one segment. Absent means "this build has no page for that segment". */
export type SegmentView = (props: SegmentViewProps) => ReactNode;

/** Injected business face of the tab entry; built once per (entry, session) by the framework. */
export interface WorkspaceInjected {
  /** Observable sources, bound to the `useWorkspace` / `useRegistry` selector hooks. */
  readonly hooks: {
    /** This session's live controller snapshot. */
    readonly workspace: HostObservable<Snapshot>;
    /** The native registry rows, for project derivation. */
    readonly registry: HostObservable<RegistrySnapshot>;
  };
  /** The registry's picker-shaped choices as of registration; live values arrive on the hook. */
  readonly workspaces: { readonly available: boolean; readonly choices: readonly WorkspaceChoice[] };
  /** This session's forwarding actions (safe before and after the pane's own lifetime). */
  readonly controller: WorkspaceActions;
  /** The pure resolver, so the shell and the composition share one copy of the rule. */
  readonly resolveProject: typeof resolveSessionProject;
  /** The composition's per-session registry; the pane reads lifecycle facts from it. */
  readonly sessions: PaneSessions;
  /** Page views by segment. A sibling owns their implementation; the shell only places them. */
  readonly views?: Partial<Record<Segment, SegmentView>>;
  /**
   * The owner action forms, as a **component** rather than a ready-made node.
   *
   * It takes the same {@link SegmentViewProps} a page view takes, and it is rendered as an
   * element (`<OwnerSurface … />`) in both places it appears — the owner Sheet and the bootstrap
   * card — so its own hooks belong to its own component scope. A `ReactNode` could not do that:
   * a node is built at `inject` time, before any of these props exist, and would either be stale
   * or would have to be called as a plain function, which would attach the surface's hooks to
   * this shell. `projectId` is `""` on the bootstrap path, where no project exists yet and the
   * surface's job is to create the binding.
   */
  readonly ownerSurface?: SegmentView;
}

/**
 * The props the runtime hands this component.
 *
 * `PropsRuntime<"conversation.view">` supplies `sessionId` (a session-scope standard prop) and
 * the tab owner's callbacks; `InjectFace` binds the `hooks` compartment to `useWorkspace` /
 * `useRegistry`; `PropsLocale` supplies the namespace-typed `t`.
 */
export type WorkspaceProps = PropsRuntime<"conversation.view"> & InjectFace<WorkspaceInjected> & PropsLocale<"ensemble.workspace">;

const SEGMENTS: readonly Segment[] = ["work", "materials", "learning", "audit"];

/** The segment's own label, from the dictionary (never a literal). */
function segmentLabel(segment: Segment, t: Translate): string {
  switch (segment) {
    case "work": return t("segmentWork");
    case "materials": return t("segmentMaterials");
    case "learning": return t("segmentLearning");
    case "audit": return t("segmentAudit");
  }
}

/** A short link glyph for the derived-project line; decorative next to the mono text. */
function LinkGlyph(): ReactNode {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M4.5 7.5 7.5 4.5M5 2.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M7 9.5l-1 1A2.5 2.5 0 0 1 2.5 7l1-1" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Render the pane.
 *
 * The derivation is inline rather than memoised on ids: it reads two snapshots that move
 * independently (registry arrival, catalogue re-read, epoch change), and a pure three-input
 * function is cheaper to re-run than to invalidate correctly.
 */
export function Workspace({ sessionId, controller, useWorkspace, useRegistry, resolveProject, views, ownerSurface, t }: WorkspaceProps): ReactNode {
  const state = useWorkspace((snapshot: Snapshot) => snapshot);
  const registry = useRegistry((snapshot: RegistrySnapshot) => snapshot);
  // One stylesheet per document, installed by an effect: importing a `.css` file would make the
  // packer emit a second build output (implementer-brief.md §2.1), and rendering a `<style>` per
  // panel would duplicate it per open session.
  useEffect(() => { ensureEnsembleStyle(); }, []);
  const [segment, setSegment] = useState<Segment>("work");
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [explain, setExplain] = useState(false);
  // Two different things, deliberately not one: `pick` is the radio selection inside the
  // ambiguous picker (defaulted to the first candidate so the control is never dead on arrival),
  // while `chosen` is the user's *answer*. Only `chosen` is fed to the derivation — defaulting a
  // candidate into that input would silently bind a project the user never picked.
  const [pick, setPick] = useState<string | undefined>(undefined);
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [bootstrap, setBootstrap] = useState(false);

  // The registry rows are the only trusted membership fact (`sessionIds`), never a path.
  const rows: WorkspaceSnapshot = useMemo(() => ({ items: registry.items }), [registry]);
  const workspace: WorkspaceRow | undefined = workspaceOfSession(sessionId, rows);

  // A catalogue read that has never succeeded is not a statement about which project this is.
  // `owner` is published only by a successful read, and every clear (disconnect, denial,
  // refusal, unload) drops it together with `projects` — so an empty `projects` here means "this
  // pane cannot read right now", never "the Host says there is none". Passing the catalogue as
  // absent keeps that distinction explicit: the resolver answers `unsupported`/`no-catalogue`
  // and this shell keeps rendering the last profile the Host *did* derive (below), instead of
  // relabelling a bound session "unbound" underneath an unreachable banner.
  const catalogueRead = state.owner !== undefined;
  const catalogue: ProjectCatalogue = catalogueRead ? { projects: state.projects } : {};

  // The derivation, re-run on every render (never cached), then the user's answer layered on
  // top of it. Both calls are pure and cheap; the first is the state the answer is validated
  // against, the second is what the pane renders.
  const derived: SessionProject = resolveProject({ sessionId, workspaces: rows, catalogue });

  // Keep the last profile this identity derived *from a catalogue*. Rule: a catalogue that was
  // never read says nothing (finding 5), so the pane must not downgrade a bound session to
  // "unbound"/"not derivable" in any window where the read is missing — a dropped connection, or
  // a refusal that cleared it — because in both the identity the Host last stated is still the
  // best available answer, and the banner says why the read is missing. The rule is deliberately
  // uniform: one "no catalogue" branch instead of a per-status table a future status could miss.
  // Only catalogue-backed verdicts are remembered: `unsupported` is the absence of an answer, and
  // an identity without a workspace has nothing to remember.
  const identity = `${sessionId ?? ""}\u0000${workspace?.workspaceId ?? ""}`;
  // Written during render on purpose: the value is a pure function of (identity, catalogue) and
  // the write is idempotent, so a double render (StrictMode) stores the same thing twice. An
  // effect would retain one render too late — exactly the frame a disconnect paints.
  const remembered = useRef<{ readonly identity: string; readonly project: SessionProject } | undefined>(undefined);
  const noCatalogue = derived.kind === "unsupported" && derived.reason === "no-catalogue";
  if (!noCatalogue && derived.kind !== "unsupported") remembered.current = { identity, project: derived };
  const retained = noCatalogue && remembered.current?.identity === identity ? remembered.current.project : undefined;
  const project: SessionProject = retained ?? resolveProject({ sessionId, workspaces: rows, catalogue, chosen: retainChoice(derived, chosen) });

  // A choice answers one ambiguous state, and only while that state still exists. When the ids
  // move, the verdict changes, or the catalogue goes away, the answer is cleared — the resolver
  // already ignores a stale id, and this keeps the component state from resurrecting it later.
  // Keyed by the *identity* as well, because one occurrence can be repointed at another session
  // (the gate does exactly that): an answer given for one session's ambiguity must not pre-answer
  // another's, even when both name the same pair of projects.
  const derivedKey = `${identity}\u0000${derived.kind === "ambiguous" ? `ambiguous:${derived.projectIds.join("\u0000")}` : derived.kind}`;
  useEffect(() => { setChosen(current => retainChoice(derived, current)); }, [derivedKey]);

  const pendingRead = retained === undefined && (noCatalogue || (state.connected && state.status === "loading" && state.projects.length === 0));
  const boundId = project.kind === "bound" ? project.projectId : undefined;

  // Select the derived project once the catalogue actually offers it. Re-selecting an identical
  // triple is a no-op inside the controller, so this cannot churn the lifetime or the watch.
  const offered = boundId !== undefined && state.projects.some((candidate: ProjectCard) => candidate.project_id === boundId);
  const selectedId = state.selected?.project_id;
  useEffect(() => {
    if (boundId === undefined || !offered || !state.connected || selectedId === boundId) return;
    controller.select(boundId);
  }, [boundId, offered, state.connected, selectedId, controller]);

  // The picker's radio selection, defaulted to the first candidate and movable with the arrows.
  const ambiguousIds = derived.kind === "ambiguous" ? derived.projectIds : undefined;
  const ambiguousKey = ambiguousIds === undefined ? "" : ambiguousIds.join("\u0000");
  useEffect(() => {
    if (ambiguousIds === undefined) { setPick(undefined); return; }
    setPick(current => current !== undefined && ambiguousIds.includes(current) ? current : ambiguousIds[0]);
  }, [ambiguousKey]);

  // Leaving a profile must not leave its one-shot surface open.
  useEffect(() => { if (project.kind !== "bound") setOwnerOpen(false); }, [project.kind]);
  useEffect(() => { if (project.kind !== "unbound") setBootstrap(false); }, [project.kind]);

  const actions: StateActions = useMemo(() => ({
    refresh: () => { controller.refreshProjects(); },
    bootstrap: () => { setBootstrap(true); },
    howItStarts: () => { setExplain(true); },
    // Recording the answer is what turns the ambiguous verdict into a bound profile; selecting
    // is the (separate, and possibly still impossible) client-side adoption of that project.
    choose: id => { setChosen(id); controller.select(id); },
  }), [controller]);

  const banners = paneBanners(state, t, {
    retry: () => { controller.refreshProjects(); },
    receipt: () => { void controller.receipt(); },
    continued: () => { if (state.query !== undefined) void controller.read(state.query, true); },
    refreshAccess: () => { controller.refreshProjects(); },
  }).filter(banner => banner.id !== "unreachable");

  // The unreachable banner is built here rather than in `panel/banners.tsx` so its recovery can
  // be honest for the one state it describes: while the connection is down, *every* read refuses
  // (`refreshProjects` early-returns on `!connected`), so an enabled "Retry now" was a control
  // that could not do anything. The connection subscription is the real recovery — it re-reads
  // the catalogue when the link returns — so the button is disabled with that as its reason.
  const unreachable = state.connected ? undefined : (
    <Banner
      key="unreachable"
      severity="danger"
      title={t("stateUnreachableTitle")}
      action={<Button variant="primary" size="sm" disabled disabledReason={t("retryWhileDisconnected")}>{t("retryNow")}</Button>}
    >
      {t("disconnected")}
    </Banner>
  );

  const navigate = (next: string): void => {
    if (!SEGMENTS.includes(next as Segment)) return;
    const target = next as Segment;
    setSegment(target);
    controller.navigate(SEGMENT_VIEW[target]);
  };

  // One props object for the owner surface, shared by the sheet and the bootstrap card, so the
  // two entries can never drift apart. `openSegment` is the same call the segment row makes.
  // `projectId` is the *effective* profile's id, so a chosen project reaches the owner forms too.
  const ownerProps: SegmentViewProps = { segment, t, state, controller, useWorkspace, projectId: boundId ?? "", openSegment: navigate };
  const OwnerSurface = ownerSurface;
  const ownerNode = OwnerSurface === undefined ? undefined : <OwnerSurface {...ownerProps} />;

  // The body: a full-pane state, or the segment's page view, or an honest placeholder.
  // Rendered as ELEMENTS, never called as functions: `StateBody` and a page view are
  // components, so calling them directly would splice their hooks into this shell's hook
  // sequence and a segment switch would then change the hook count of `Workspace` itself
  // (React error #310, measured in the client gate). `StateBody` happens to hold no hooks
  // today, but that is a property of its current implementation, not of its contract.
  const View = views?.[segment];
  const hasState = paneState(project) !== undefined;
  const split = !hasState && View !== undefined;
  const bannerIds = [...(unreachable === undefined ? [] : ["unreachable"]), ...banners.map(banner => banner.id)];

  const stateAttributes = {
    // The Client's own facts, published for the same reason the previous render layer did: from
    // outside, "the control does nothing" and "the archive refused" are indistinguishable.
    "data-connection": state.connected ? "connected" : "disconnected",
    "data-status": pendingRead ? "loading" : state.status,
    "data-watching": state.watching ? "yes" : "no",
    // The profile the pane is *rendering*: the controller's selection when it has one, otherwise
    // the derived id — so a chosen project is visible here before (or without) the controller
    // adopting it, and never silently disagrees with `data-profile`.
    "data-selected": selectedId ?? boundId ?? "",
    "data-epoch": state.selected?.authorization_epoch ?? "",
    "data-view": segment,
    "data-profile": pendingRead ? "pending" : project.kind,
    "data-profile-source": retained === undefined ? "current" : "retained",
    "data-project": boundId ?? "",
    "data-reason": project.kind === "unsupported" ? project.reason : "",
  };

  const completeness = state.page?.completeness;
  return (
    <main className="ensemble-workspace ens-shell" aria-label={t("title")} {...stateAttributes}>
      <div className="ens-shell-pane">
        <header className="ens-shell-head">
          <span className="ens-shell-derived" title={t("derivedProjectTooltip")}>
            <LinkGlyph />
            <span>{state.selected?.title ?? workspace?.title ?? t("statePending")}</span>
          </span>
          {completeness !== undefined ? (
            <Badge tone={completeness === "partial" ? "warn" : "ok"}>{t(completeness === "partial" ? "partial" : "complete")}</Badge>
          ) : null}
          <span className="ens-shell-head-gap" />
          <Button variant="ghost" size="sm" onClick={() => setOwnerOpen(true)} aria-haspopup="dialog" aria-expanded={ownerOpen}>
            {t("ownerActions")} ⋯
          </Button>
        </header>
        <div className="ens-shell-segrow">
          <SegmentedControl
            label={t("segmentsLabel")}
            name={`ensemble-segment-${sessionId}`}
            items={SEGMENTS.map(item => ({ id: item, label: segmentLabel(item, t) }))}
            value={segment}
            onChange={navigate}
          />
        </div>
        <div className="ens-shell-banners" data-banners={bannerIds.join(" ")}>
          {unreachable}
          {banners.map(banner => banner.node)}
        </div>
        <div className="ens-shell-body" data-body={split ? "split" : "single"}>
          {hasState ? (
            <StateBody project={project} t={t} actions={actions} owner={catalogueRead} workspace={workspace} ownerSurface={ownerNode} explain={explain} selected={pick} bootstrap={bootstrap} />
          ) : View !== undefined && boundId !== undefined ? (
            <View segment={segment} t={t} state={state} controller={controller} useWorkspace={useWorkspace} projectId={boundId} openSegment={navigate} />
          ) : pendingRead ? (
            <div className="ens-shell-state" role="status">
              <Skeleton rows={4} label={t("statePending")} />
            </div>
          ) : (
            <div className="ens-shell-placeholder">
              <EmptyState title={segmentLabel(segment, t)}>{t("segmentViewMissing")}</EmptyState>
            </div>
          )}
        </div>
        {state.newer_revision !== undefined ? (
          <div className="ens-shell-status">
            <span>{t("statusNewerRevision")}</span>
            <Mono value={state.newer_revision} label={t("copyValue")} copiedLabel={t("copiedValue")} />
            <Button variant="secondary" size="sm" onClick={() => { void controller.refreshView(); }}>{t("refreshView")}</Button>
          </div>
        ) : null}
      </div>
      {/* The owner surface is rare, so it is a sheet and not a segment (direction-c-tab.md §3).
        * When the sibling's forms are not in this build the sheet says so rather than showing
        * disabled controls with no explanation. */}
      <Sheet open={ownerOpen} onClose={() => setOwnerOpen(false)} title={t("ownerActionsTitle")}>
        {ownerNode ?? <p className="ensemble-muted" data-owner-surface="absent">{t("ownerActionsMissing")}</p>}
      </Sheet>
    </main>
  );
}

/** Re-exported so the composition can type the registry it threads through `inject`. */
export type { PaneSessions };

/**
 * Render a preview body as React nodes.
 *
 * The safety boundary, unchanged from the previous render layer and still owned here because
 * page views render record text through it: only a **generated projection** (no `digest`) is
 * entity-decoded and lightly formatted. Original artifact bytes (which carry a `digest`) are
 * shown verbatim so a literal `&#45;` the user wrote stays `&#45;` and the download remains
 * byte-faithful. HTML tags, image syntax, link syntax, fenced code and block quotes are never
 * produced; every node is a React text/heading/list item — no `dangerouslySetInnerHTML`.
 * @param props - the content and whether it is a generated projection.
 * @returns the inert node tree.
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

/**
 * The plugin's own glyph.
 *
 * No longer a sidebar row (the tab's label is the strip's own text), but kept exported because
 * it is the only brand mark this plugin has and a page view or a state card may want it.
 * @returns the inline SVG.
 */
export function EnsembleIcon(): ReactNode {
  return <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3 4h6v6H3zm8 0h6v6h-6zM3 12h6v4H3zm8 0h6v4h-6z" stroke="currentColor" strokeWidth="1.5" /></svg>;
}
