import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-client-ui-renderer/client";
import type {} from "@deepseek-ai/dsh-client-ui-layout/client";
import type {} from "@deepseek-ai/dsh-client-locale/client";
// Type-only: declares `conversation.view` in SlotMap so this registration is checked against the
// published contract instead of a cast. The runtime never loads it (see meta.ts).
import type {} from "@deepseek-ai/dsh-client-ui-conversation/lib/types/client/index.d.ts";
import type { ConnectionHandle } from "@deepseek-ai/dsh-client-connection/client";
import type {} from "@deepseek-ai/dsh-api-gateway/client";
import { archiveRemote } from "./remote.ts";
import type { ArchiveRemote } from "./protocol.ts";
import { Workspace, type WorkspaceInjected } from "./workspace.tsx";
import { en, zh, NS, type LocaleKey } from "./locales.ts";
import { workspaceChoices, type WorkspaceRegistry } from "./workspaces.ts";
import { observeWorkspaces, type RegistryContext } from "./registry-seam.ts";
import { PaneSessions } from "./panel/session-source.ts";
import { resolveSessionProject } from "./session-project.ts";
import { WorkView } from "./pages/work.tsx";
import { MaterialsView } from "./pages/materials.tsx";
import { LearningView } from "./pages/learning.tsx";
import { AuditView } from "./pages/audit.tsx";
import { ActionsView } from "./pages/actions.tsx";

const VIEWS: WorkspaceInjected["views"] = {
  work: WorkView, materials: MaterialsView, learning: LearningView, audit: AuditView,
};
const OWNER: WorkspaceInjected["ownerSurface"] = ActionsView;

declare module "@deepseek-ai/dsh-client-ui-slots" {
  interface LocaleNamespaceMap { "ensemble.workspace": LocaleKey; }
}
/** Only these two exports belong to the lazy Client factory. Runtime dependencies come from the official composition. */
export const inject = ["slots", "locale", "layout", "remote", "connection"];
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const connection = ctx.get("connection") as ConnectionHandle;
  const unmountRemote = await ctx.remote.$mount(archiveRemote);
  // A mounted Remote namespace is its own Cordis service, and this runtime refuses
  // to hand one out to a plugin that did not inject it: reading
  // `ctx.remote.ensembleArchive` directly throws "cannot get property without
  // inject" and the whole Client entry fails to activate (the page then paints
  // nothing at all). So the UI is composed inside `ctx.inject` for the namespace
  // the contribution just created — the same shape the shipped action-cards and
  // plugin-recommendation plugins use.
  let disposeUi: (() => Promise<void>) | undefined;
  try {
    const ui = ctx.inject(["remote.ensembleArchive"], (inner) => {
      const remote = (inner.remote as typeof inner.remote & { readonly ensembleArchive: ArchiveRemote }).ensembleArchive;
      disposeUi = compose(inner, remote);
    });
    try {
      await ui;
    } catch (error) {
      await ui.dispose();
      throw error;
    }
  } catch (error) {
    await unmountRemote();
    throw error;
  }
  return async () => {
    if (disposeUi !== undefined) await disposeUi();
    await unmountRemote();
  };
}

/**
 * The raw registry rows, read straight off the service.
 *
 * The controller's published `workspaces` value carries only the picker shape
 * `{workspace_id, title, path}` — it drops `sessionIds`, which is the one field project
 * derivation is allowed to trust (recon-session.md §1c, session-project.ts). So the pane needs
 * the rows themselves, from the same service and the same deferred scope.
 * @param registry - the native registry service, or undefined when not composed.
 * @returns the rows as the registry holds them, or an empty list.
 */
function registryRows(registry: WorkspaceRegistry | undefined): readonly unknown[] {
  if (registry === undefined || typeof registry.list?.getSnapshot !== "function") return [];
  const snapshot = registry.list.getSnapshot();
  return Array.isArray(snapshot.items) ? snapshot.items : [];
}

/**
 * The Client's own composition: dictionaries, the conversation-tab contribution, connection
 * driven state and unload cleanup.
 * @param ctx - context that has `remote.ensembleArchive` injected.
 * @param remote - the mounted owner Remote.
 * @returns the disposer that releases everything this composition registered.
 */
function compose(ctx: Context, remote: ArchiveRemote): () => Promise<void> {
  const connection = ctx.get("connection") as ConnectionHandle | undefined;
  const sessions = new PaneSessions(remote);
  const disposers: (() => void)[] = [];
  // The native Workspace registry arrives on the framework's schedule, not ours.
  //
  // `dsh-api-workspace-controller` publishes the `workspaces` service only after it has mounted
  // `remote.workspace` (`src/client/service.ts:126`, inject `['remote','remote.workspace']`), so
  // on a fresh Host it can apply *after* this plugin. A single `ctx.get("workspaces")` therefore
  // captures `undefined` forever and the pane would report "no workspace yet" on a Host that has
  // one. The shipped `dsh-client-ui-sidebar-browser` solves exactly this with the deferred
  // `ctx.inject(['workspaces'], scope => …)` form, which runs when the service *arrives*,
  // re-runs when it is replaced, and disposes when it is unloaded. This stays an *optional*
  // child scope rather than a module-level `inject` entry, so a Host that composes no registry
  // still activates the plugin and renders its explicit "no workspace yet" state.
  //
  // ONE feeder, then fanned out: `PaneSessions` pushes the picker value into every live
  // controller, and the same read feeds the derivation rows. `observeWorkspaces` is the single
  // subscriber for the choices — a second subscriber calling `setWorkspaces` would flap them.
  const registryState: { current?: WorkspaceRegistry } = {};
  const registryScope = ctx.inject(["workspaces"], (scope) => {
    registryState.current = (scope as unknown as { workspaces?: WorkspaceRegistry }).workspaces;
    const publishRows = (): void => { sessions.setRegistry(registryRows(registryState.current)); };
    publishRows();
    // A *second* subscriber on the same list, reading only the rows: `observeWorkspaces` below is
    // the single feeder for the picker-shaped choices, and two writers of that value would flap
    // it. Rows and choices are different projections of one snapshot, so neither can contradict
    // the other, and a registry that arrives late still reaches the derivation.
    const list = registryState.current?.list;
    const unsubscribe = typeof list?.subscribe === "function" ? list.subscribe(publishRows) : undefined;
    return () => { unsubscribe?.(); registryState.current = undefined; publishRows(); };
  });
  disposers.push(() => { void registryScope.dispose(); });
  disposers.push(observeWorkspaces(ctx as unknown as RegistryContext, value => sessions.setWorkspaces(value)));
  const bind = ctx.locale.register(NS, { en, zh });
  disposers.push(bind);
  const t = ctx.locale.bind(NS);
  // ONE `conversation.view` entry. The old keyed `main` page and the `sidebar.panellist` row are
  // gone: the tab strip is the Host's own navigation, and a second navigation system beside it
  // was the structural cause of the duplicate-context defects this redesign removes
  // (decision.md, "Why the old surface is removed"). Nothing is registered into
  // `conversation.session.header.views.actions` either: while that list is empty no width budget
  // applies, so this tab can never be folded into a More menu
  // (ConversationSession.tsx:125-149).
  //
  // `order: 50` sits after the strip's real occupants — `chat` 0, `trajectory` 10, `stats` 40 —
  // so Ensemble reads as the last tab rather than displacing a first-party view. `label` is a
  // thunk: the strip re-reads it per render, so the tab follows the active locale without
  // re-registration. `inject` is called with the occurrence's session id — the same value the
  // component receives as the standard `sessionId` prop — and returns plain data plus one
  // observable per session, never a controller captured at registration time.
  disposers.push(ctx.slots.inject("conversation.view", () => ctx.slots.register({
    name: "conversation.view",
    id: "ensemble",
    order: 50,
    locale: NS,
    label: () => t("title"),
    inject: (sessionId): WorkspaceInjected => ({
      hooks: { workspace: sessions.source(sessionId), registry: sessions.registry },
      workspaces: workspaceChoices(registryState.current),
      controller: sessions.source(sessionId).controllerActions,
      resolveProject: resolveSessionProject,
      sessions,
      views: VIEWS,
      ownerSurface: OWNER,
    }),
  }, Workspace)));
  let activeGeneration: number | undefined;
  const syncConnection = (): void => {
    if (connection === undefined) return;
    const generation = connection.generation.getSnapshot()?.id;
    const connected = connection.state.getSnapshot() === "connected" && generation !== undefined;
    if (connected && generation === activeGeneration) return;
    activeGeneration = connected ? generation : undefined;
    sessions.setConnection(connected, generation);
  };
  if (connection !== undefined) {
    disposers.push(connection.state.subscribe(syncConnection), connection.generation.subscribe(syncConnection));
    syncConnection();
  }
  // Owner access is revalidated on focus, not cached across an unattended tab.
  if (typeof window !== "undefined") {
    const revalidate = (): void => { sessions.revalidate(); };
    window.addEventListener("focus", revalidate);
    disposers.push(() => window.removeEventListener("focus", revalidate));
  }
  return async () => {
    // Every session scope is disposed, not just the one the last tab showed: a closed tab must
    // not leave a watch, a catalogue read or a request in flight.
    sessions.disposeAll();
    for (const dispose of disposers.reverse()) dispose();
  };
}
