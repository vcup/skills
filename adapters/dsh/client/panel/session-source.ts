/**
 * One session's live workspace source, and the fan-out every session shares.
 *
 * Why a facade instead of handing the controller to the slot's hook compartment directly: the
 * slot framework memoises an entry's `inject()` face per (entry, session binding)
 * (`scoped-slots.tsx`, `sessionInjectCache`). If the panel released its controller on unmount —
 * which it must, or a closed tab leaks a watch — the memoised face would still hold the
 * *disposed* controller after a remount, and the hook would subscribe to an object that never
 * publishes again. So the compartment receives a stable {@link PaneSource} per session, and the
 * source acquires a controller when it gains its first subscriber and releases it when its last
 * subscriber goes away. `useWorkspace(selector)` therefore keeps exactly the shape the page
 * views already consume, while the controller's lifetime is tied to the mounted pane.
 *
 * What is global, and therefore fanned out rather than duplicated:
 * - the Remote (DSH gives a plugin one connection; only *state* is keyed — recon-session.md §4);
 * - the native Workspace registry (one feeder pushes into every live controller — two feeders
 *   would flap `setWorkspaces`);
 * - the connection state and the focus revalidation.
 *
 * @module adapters/dsh/client/panel/session-source
 */
import type { HostObservable } from "@deepseek-ai/dsh-client-ui-slots";
import type { ArchiveRemote } from "../protocol.ts";
import type { Snapshot, WorkspaceController } from "../controller.ts";
import { SessionScopes } from "../session-scope.ts";
import type { WorkspaceChoice } from "../workspaces.ts";
import type { WorkspaceActions } from "../workspace.tsx";

/** The native registry rows, as this module publishes them for project derivation. */
export interface RegistrySnapshot {
  readonly items: readonly unknown[];
}

/** What one session's pane subscribes to. Same observable contract the Host's own hooks use. */
export type WorkspaceSource = HostObservable<Snapshot>;

/** Nothing is attached: the pane renders its pending state, not stale data. */
const detached: Snapshot = {
  connected: false, watching: false, status: "loading", projects: [], view: "work", loading: false, submitting: false,
};

/** The calls a page view may make. Read off the controller type so it cannot drift from it. */
type Live = { [K in keyof WorkspaceActions]: WorkspaceActions[K] };

/**
 * Actions that stay callable across attach cycles.
 *
 * Every method resolves the *current* controller at call time, never a captured one: after a
 * remount the source holds a different instance, and a captured reference would be the disposed
 * one. Before the first attach — or after the last detach — a call is a no-op, which is the
 * honest behaviour for a control that is not on screen; `canManage` answers `false` so a form
 * that survives one more frame disables itself instead of arming a dead write.
 */
function detachedActions(resolve: () => Live | undefined): WorkspaceActions {
  const call = <K extends keyof Live>(name: K) => (...args: Parameters<Live[K]>): ReturnType<Live[K]> => {
    const controller = resolve();
    if (controller === undefined) return (name === "canManage" ? false : undefined) as unknown as ReturnType<Live[K]>;
    return (controller[name] as (...inner: Parameters<Live[K]>) => ReturnType<Live[K]>)(...args);
  };
  return {
    approve: call("approve"), choose: call("choose"), select: call("select"), navigate: call("navigate"),
    refreshProjects: call("refreshProjects"), refreshView: call("refreshView"), read: call("read"),
    canManage: call("canManage"), prepare: call("prepare"), cancelPreview: call("cancelPreview"),
    submit: call("submit"), receipt: call("receipt"), readDestinations: call("readDestinations"),
    grants: call("grants"), readEnvironment: call("readEnvironment"), prepareEnvironment: call("prepareEnvironment"),
    submitEnvironment: call("submitEnvironment"), cancelEnvironment: call("cancelEnvironment"),
  };
}

/** What a pane reads from the composition, by callback so a value can never be stale. */
export interface SharedSources {
  readonly workspaces: () => { available: boolean; choices: readonly WorkspaceChoice[] } | undefined;
  readonly connection: () => { connected: boolean; generation: number | undefined };
}

/**
 * One session's pane: a stable observable over whichever controller currently holds it.
 *
 * Subscriber-counted on purpose. The slot strip renders one view at a time
 * (`DefaultConversationViews.tsx`), so a tab switch unmounts this pane and the next switch
 * mounts it again; both must be cheap and neither may leave a watch running.
 */
export class PaneSource implements WorkspaceSource {
  private controller: WorkspaceController | undefined;
  private generation: number | undefined;
  private unsubscribe: (() => void) | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly actions: WorkspaceActions;
  constructor(
    private readonly sessionId: string,
    private readonly scopes: SessionScopes,
    private readonly remote: ArchiveRemote,
    private readonly shared: SharedSources,
  ) {
    this.actions = detachedActions(() => this.controller as unknown as Live | undefined);
  }

  /** The actions this session's pane may call; stable across attach cycles. */
  get controllerActions(): WorkspaceActions { return this.actions; }

  /** The controller currently serving this pane, if it is attached. */
  get live(): WorkspaceController | undefined { return this.controller; }

  readonly getSnapshot = (): Snapshot => this.controller?.getSnapshot() ?? detached;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.acquire();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.release();
    };
  };

  /** Acquire (or re-acquire) this session's controller and hand it the shared facts. */
  private acquire(): void {
    // A blank id would be refused by `SessionScopes.forSession` (it must never memoise one shared
    // scope under `""`), and this pane still has to render: the shell shows its no-session state
    // and no controller, read or watch is created on behalf of an identity nobody named.
    if (typeof this.sessionId !== "string" || this.sessionId.trim() === "") return;
    const controller = this.scopes.forSession(this.sessionId, this.remote);
    this.controller = controller;
    // Shared facts first, then the connection: `connection(true)` reads the catalogue, and the
    // picker's rows must already be there when it does.
    controller.setWorkspaces(this.shared.workspaces());
    const { connected, generation } = this.shared.connection();
    this.generation = connected ? generation : undefined;
    this.unsubscribe = controller.subscribe(() => { for (const notify of this.listeners) notify(); });
    // `connection()` publishes synchronously up to its first await, so the pane's first render
    // after subscribe already sees "loading" rather than the fresh controller's "disconnected".
    void controller.connection(connected).catch(() => {});
    for (const notify of this.listeners) notify();
  }

  /** Release this session's controller. Safe to call twice or after a dispose. */
  private release(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.controller = undefined;
    this.scopes.release(this.sessionId);
  }

  /** Connection moved (the composition owns the single subscription, then fans it out here). */
  connectionChanged(connected: boolean, generation: number | undefined): boolean {
    if (this.controller === undefined) return false;
    if (connected && generation === this.generation) return false;
    this.generation = connected ? generation : undefined;
    void this.controller.connection(connected).catch(() => {});
    return true;
  }

  /** Authority may have moved (window focus, reconnect): re-read the catalogue. */
  revalidate(): void {
    if (this.controller === undefined) return;
    this.controller.invalidate();
    void this.controller.refreshProjects().catch(() => {});
  }
}

/**
 * The composition's per-session registry: one `SessionScopes`, one source per session, and the
 * single fan-out points for the shared facts.
 *
 * Created once by `apply` and disposed on unload. Nothing here is a module-level singleton — a
 * second Host on the same page would get its own instance.
 */
export class PaneSessions {
  readonly scopes = new SessionScopes();
  /** The registry rows as an observable, for the pane's project derivation. */
  readonly registry: HostObservable<RegistrySnapshot>;
  private readonly sources = new Map<string, PaneSource>();
  private readonly listeners = new Set<() => void>();
  private registryValue: RegistrySnapshot = { items: [] };
  private workspacesValue: { available: boolean; choices: readonly WorkspaceChoice[] } | undefined;
  private connected = false;
  private generation: number | undefined;
  constructor(private readonly remote: ArchiveRemote) {
    this.registry = {
      getSnapshot: () => this.registryValue,
      subscribe: (listener: () => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
      },
    };
  }

  /** The stable observable handed to one session's `inject` face. */
  source(sessionId: string): PaneSource {
    const existing = this.sources.get(sessionId);
    if (existing !== undefined) return existing;
    const source = new PaneSource(sessionId, this.scopes, this.remote, {
      workspaces: () => this.workspacesValue,
      connection: () => ({ connected: this.connected, generation: this.generation }),
    });
    this.sources.set(sessionId, source);
    return source;
  }

  /** Publish the native registry rows (one feeder, called from the composition's registry scope). */
  setRegistry(items: readonly unknown[]): void {
    this.registryValue = { items };
    for (const listener of this.listeners) listener();
  }

  /** Publish the picker-shaped choices after the same feeder reported them. */
  setWorkspaces(value: { available: boolean; choices: readonly WorkspaceChoice[] } | undefined): void {
    this.workspacesValue = value;
    // One global value, fanned out: a controller created later reads it in `acquire()`.
    for (const source of this.sources.values()) source.live?.setWorkspaces(value);
  }

  /** Publish the connection state to every live pane. */
  setConnection(connected: boolean, generation: number | undefined): void {
    this.connected = connected;
    this.generation = connected ? generation : undefined;
    for (const source of this.sources.values()) source.connectionChanged(connected, this.generation);
  }

  /** Re-read every live pane's authority (window focus). */
  revalidate(): void {
    for (const source of this.sources.values()) source.revalidate();
  }

  /** Whether any pane currently holds a controller — the unload leak assertion. */
  activeCount(): number { return this.scopes.activeCount(); }

  /** Dispose every controller and forget every source. Idempotent. */
  disposeAll(): void {
    this.scopes.disposeAll();
    this.sources.clear();
    this.listeners.clear();
  }
}
