/**
 * One `WorkspaceController` per session.
 *
 * Why the state is keyed per session: this Client's surface is a conversation-view tab, so it
 * exists **once per session**, and two sessions can be accounted to different native
 * Workspaces. `WorkspaceController` holds a single `selected` project plus its page/query
 * cursors (`controller.ts`: `select`, `refreshProjects`, `publish`), so one shared instance
 * would let the second tab's selection clobber the first tab's — including the cursor of a
 * page it still has on screen. What stays global is the Remote: DSH gives a plugin one
 * connection and no per-session RPC, so every controller built here speaks the same wire and
 * only the state is keyed.
 *
 * What this module deliberately does not do: it does not re-implement, wrap, narrow or
 * re-time the controller. It constructs the same class the Client entry constructs today,
 * with the same constructor arguments and the same wire calls, exactly once per session id,
 * and releases it through the controller's own `dispose()`.
 *
 * The Remote captured for a session is the one supplied on first construction, and it is not
 * re-read on later calls on purpose: comparing remote identity per render would churn the
 * controller whenever a caller wrapped it. Re-mounting the Remote namespace is a
 * composition-level event, and the composition disposes the whole registry when it unloads
 * (`disposeAll`), so a remounted Remote always gets fresh controllers.
 *
 * @module adapters/dsh/client/session-scope
 */
import { WorkspaceController } from "./controller.ts";
import type { ArchiveRemote } from "./protocol.ts";

/** How a scope builds a controller. Overridable so a caller can pin the operation-id factory. */
export interface SessionScopesOptions {
  readonly create?: (remote: ArchiveRemote) => WorkspaceController;
}

const defaultCreate = (remote: ArchiveRemote): WorkspaceController => new WorkspaceController(remote);

/**
 * A registry of live controllers, keyed by session id.
 *
 * Not a singleton: the composition creates exactly one of these, passes it down, and disposes
 * it on unload. Nothing here reaches for a module-level global, a React context, or a Cordis
 * context — the caller owns the lifetime.
 */
export class SessionScopes {
  private readonly scopes = new Map<string, WorkspaceController>();
  private readonly create: (remote: ArchiveRemote) => WorkspaceController;
  constructor(options: SessionScopesOptions = {}) { this.create = options.create ?? defaultCreate; }

  /**
   * The controller for one session, constructed on first use and memoised afterwards.
   *
   * A blank id is refused rather than memoised: keying by `""` would hand two tabs that have
   * no session yet the *same* controller, which is exactly the clobbering this module exists
   * to prevent.
   * @param sessionId - the slot's session identity.
   * @param remote - the mounted owner Remote.
   * @returns the one controller for that session id.
   */
  forSession(sessionId: string, remote: ArchiveRemote): WorkspaceController {
    if (typeof sessionId !== "string" || sessionId.trim() === "") throw new Error("session-scope: forSession requires a session identity");
    const existing = this.scopes.get(sessionId);
    if (existing !== undefined) return existing;
    const controller = this.create(remote);
    this.scopes.set(sessionId, controller);
    return controller;
  }

  /**
   * Whether a session currently has a live controller, without constructing one.
   * @param sessionId - the session to ask about.
   * @returns true when a controller is registered for it.
   */
  has(sessionId: string): boolean { return this.scopes.has(sessionId); }

  /**
   * Dispose exactly one session's controller and forget it.
   *
   * Safe to call twice, and safe for an id this registry never held: the second call disposes
   * nothing and reports false.
   * @param sessionId - the session to release.
   * @returns whether this call disposed a controller.
   */
  release(sessionId: string): boolean {
    const controller = this.scopes.get(sessionId);
    if (controller === undefined) return false;
    this.scopes.delete(sessionId);
    controller.dispose();
    return true;
  }

  /** Dispose every controller. Idempotent; a later `forSession` starts a fresh one. */
  disposeAll(): void {
    for (const controller of this.scopes.values()) controller.dispose();
    this.scopes.clear();
  }

  /** How many controllers are live. This is the leak assertion a teardown gate needs. */
  activeCount(): number { return this.scopes.size; }
}
