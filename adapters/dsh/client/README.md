# Ensemble Client workspace

The browser entry contributes one `conversation.view` entry — a tab in DSH's own conversation-view strip — and nothing else: no `main` page, no `sidebar.panellist` row, no replacement root, no separate debug application. It exports only `inject` and `apply`. The tab labels itself from the active locale, and everything it shows is derived from the session it was opened in.

## The contribution

```ts
ctx.slots.inject("conversation.view", () => ctx.slots.register({
  name: "conversation.view", id: "ensemble", order: 50, locale: NS,
  label: () => t("title"),
  inject: (sessionId) => ({ hooks: { workspace, registry }, controller, resolveProject, sessions, views, ownerSurface }),
}, Workspace));
```

- `order: 50` sorts it after the strip's first-party entries — `chat` 0 and `trajectory` 10 in the published sources, and `stats` 40 in the tested profile — so it reads as the last tab rather than displacing one.
- `label` is a thunk: the strip re-reads it per render, so the tab follows the active locale without re-registration. The dictionary name is `Ensemble` in both languages.
- Nothing is registered into `conversation.session.header.views.actions`. While that list is empty no width budget applies, so this tab cannot be folded into a More menu — which is also why pinning and folding are untested.

A `scope: 'session'` entry receives the framework's session kit — `sessionId`, `useSession`, `useProjection`, `useAccess` — plus the strip's owner props (`inspectCall`, `viewRequest`, `openView`, `completeViewRequest`), the entry's injected face and the namespace-bound `t`. The pane consumes `sessionId`; the one-shot focus-request channels are not used yet.

`inject` is called with the occurrence's session id and returns plain data plus one observable per session (`hooks.workspace`, `hooks.registry`), never a controller captured at registration time.

**Why `ctx.inject(["remote.ensembleArchive"], …)` is still required.** A mounted Remote namespace is its own Cordis service, and this runtime refuses to hand a service to a plugin that did not inject it: reading `ctx.remote.ensembleArchive` directly throws `cannot get property without inject`, and the whole entry then fails to activate — the page paints nothing at all. So `apply` mounts the namespace and composes the UI inside `ctx.inject` for it; a failure there disposes both the UI scope and the mount.

## Opening it as a user

Install the package into a profile that has an app row (`dsh plugin --profile web add <tgz>`), start the Host (`dsh --profile web`), and open the URL it prints. In a session with a conversation, the strip carries an **Ensemble** tab after Chat and Trajectory; selecting it mounts the pane, selecting another tab unmounts it.

Two Host facts a reader hits immediately, both measured on a real Host rather than inferred:

- **A native Workspace must exist first.** The archive refuses to initialize until the Host has a Workspace, because a source descriptor names a Workspace id and its directory. Create one the ordinary way (New session → choose a folder); the initialize form then lists the registry's own rows, so binding never asks a person to type an internal id. If the registry is not composed at all, the Client says so instead of offering an empty box.
- **The two credentials are not interchangeable.** The page and WebSocket need the cookie from `GET /?token=…`; the Remote needs the cookie from `GET /connect?token=…`. The Host answers 401 to each other's credential on the page route. Anything that drives this UI takes the browser cookie for the page and the API cookie for Remote calls, and the gate asserts the distinction.

## Deriving the project

The tab never asks which project to show. It resolves one per render, from two facts, and refuses to guess at every gap:

1. **session → Workspace**: `WorkspaceView.sessionIds.includes(sessionId)`. Membership is the only trusted join. `cwd` and `path` are strings, and two equal path strings prove nothing — a copied, renamed or symlinked directory shares a string without being the same Workspace.
2. **Workspace → project**: a catalogue row whose `binding.native_workspace_ref` equals that `workspaceId`. `binding.canonical_address` is deliberately not compared: the Host's own `Store.resolve` matches on `nativeWorkspaceRef` + `worldIdentity`, so the address is metadata about the same binding, not a second identity.

The wire distinguishes three states, and the pane keeps them apart:

| Wire | Meaning | Verdict |
|---|---|---|
| `binding` = descriptor | exactly one active binding, naming a Workspace | `bound` |
| `binding: null`, `binding_state: "none"` | a statement: this project has no single active binding | not a candidate |
| `binding: null`, `binding_state: "multiple"` | several active bindings; the refs are not on the wire | maybe a candidate — see below |
| both keys absent | this Host predates the fields: it cannot say | `unsupported` / `host-cannot-say` |

The remaining verdicts, each with its own sentence and one recovery action: `no-session`; `no-workspace` (no registry row accounts for this session); `unbound` (a readable catalogue names no project for this Workspace — an owner gets the bootstrap form, a non-owner the same name without it); `ambiguous` (two or more projects definitely claim it — the only legitimate picker, and a user's answer can only select one of the ids the derivation named); and `unsupported` with `no-catalogue`, `unreadable` (a self-contradictory row, or a `binding_state` this Client does not know) or `unattributable-candidate`.

`unattributable-candidate` is the case that must not be resolved by confidence: one project names this Workspace while another says its binding is *several*, so the Host would answer `binding_ambiguous`. The Client may not answer `bound`, and `data-project` stays empty.

Two further rules live in the shell. A catalogue read that never succeeded is ignorance, not a statement, so the last catalogue-backed verdict for the same (session, workspace) identity is republished with `data-profile-source="retained"` and a banner explaining the missing read; an `unreadable` catalogue is never retained, because it is the absence of an answer. And the derivation is re-run on every render, never cached, so a rebind or an authority change shows up immediately.

The pane publishes these facts on its root element for anyone else's gate: `data-connection`, `data-status`, `data-watching`, `data-selected`, `data-epoch`, `data-view`, `data-profile`, `data-profile-source`, `data-project`, `data-reason`.

## The four segments

One labelled radiogroup, `Work | Materials | Learning | Audit`, mapping to four of the controller's views (`work`, `materials`, `reading`, `history`):

- **Work** — invocations as a ledger: a real `<table>` with status pill, title, identity and object revision in mono, and a goal excerpt; rows are grouped active → paused → rest and keyboard-navigable. The inspector is the selected invocation's story in reading order: checkpoint (goal, next action, candidate), one timeline of attempts, contributions and checks with their status, author, revision and limits, then the decision strip. That strip is present, readable and inert: `Review decision` and the form are gated on `controller.canManage("decide")`, which is false for records, because a decision is written by an Ensemble model tool — the copy says so instead of arming a control that could only fail. `Switch invocation` returns to the list; `Open history` moves to Audit.
- **Materials** — artifacts with kind, title, identity and object revision, plus an inert preview. `Original bytes` re-reads the same artifact with `content_mode: "bytes"` pinned to the same read revision and shows it as a `<pre>`; the preview is text and headings only, with no `dangerouslySetInnerHTML`, no `<img>`, no link and no remote fetch.
- **Learning** — Lessons and Reading as two scopes of one master list, both readable immediately. Lessons use the documented browse query (an empty task context means unknown applicability, which the archive returns and the pane labels), with task context, domain and free text behind one disclosure. Reading is domain-bound, so the domain list is read first and offered as a `<select>` over what the archive already holds.
- **Audit** — one object's committed history, newest first. The object is picked from the archive's own artifact page with the invocation list as fallback, never typed; each row states revision, action, sequence and changed count, with commit id, operation id and the exact changed refs behind a disclosure.

## The owner sheet

Owner actions are rare, so they are not a segment: the header's `Owner actions ⋯` control opens a sheet (`role="dialog"`) with two sections, in this order.

**Environment preferences** come first, and only when the project is bound — on the bootstrap path there is no project, and the ledger is read through a project's owner authority. The section carries its own ledger revision and its own two-step copy (`Review environment change` / `Submit reviewed environment change`, deliberately not the project form's labels, so a reader and a gate can tell which pipeline runs). A save is never shown as an apply: saved and applied are stated separately, and an apply carries `expected_revision` equal to the environment ledger revision, no `project_id` at all, and each target's exact `expected_native_revision`. Three states it refuses to paper over: a preview that went stale against a moved ledger revision disables Submit with the reason; an unconfirmed apply offers exactly one recovery action, the reconcile, and blocks every other control; a Host that reports no environment ledger says so instead of rendering an empty form that reads as "you have no preferences".

**The declarative action form** below it is generated from `management.ts`: a grouped `select[name="action"]` over the access actions (`grant`, `revoke`, `rebind`, `takeover`, `assign_reviewer`, `pause`, `resume`) and the maintenance operations this deployment declares, each with its own field spec and field-level errors. The pipeline is fixed:

- **Review** freezes one request against one snapshot (`prepare`); the panel names the action, the project, the expected revision and the authorization epoch, with the raw request behind a disclosure.
- **Submit** sends exactly that frozen payload (`submit`), carrying `expected_revision` and one `operation_id`, so a retry cannot become a second write.
- **Receipt** is the settled outcome. An unconfirmed write keeps its operation key and blocks further writes until the receipt is read — the one case where the sheet shows a single recovery action and no second submit.
- **Stale review**: when the watch reports a revision newer than the one the review froze, Submit disables with a stated reason and the review stays readable. It is not silently discarded: the operator cancels and reviews again.
- **Bootstrap profile**: with no project the form is `initialize` only, with `expected_revision: absent`; after a committed `initialize`/`bind`/`rebind` the sheet leaves for Work.

## Tokens and primitives

`ui/tokens.ts` holds the plugin's `--ens-*` layer, every value derived from the host's `--dsw-*` vocabulary (or a `color-mix` of one) with a literal fallback so the sheet also renders standalone. No raw hex outside a fallback, no `--dsr-*` (that namespace exists in no installed stylesheet), no `@import`, no remote `url()`, no web fonts, everything scoped under `.ensemble-workspace`. Dark mode is keyed off `body[data-ds-dark-theme]` alone — never `prefers-color-scheme`, which cannot see a Host that themes by attribute — and tertiary ink is raised until it passes AA on every surface the sheet defines, in both themes.

`ui/component-css.ts` holds the component rules and `tokens.ts` concatenates it, so the packer still sees one output: a `.css` import would make Bun emit a second build output and the packer hard-fails on more than one. `panel/style.ts` owns the shell geometry (30px header, 34px segment row, 300px master / fluid inspector split, the narrow-pane rules) and the one installer, `ensureEnsembleStyle()`, which writes a single marked `<style>` per document — not one per open session.

`ui/primitives.tsx` is a vendored, dependency-free kit importing React only: the host's `@deepseek-ai/dsh-client-ui-primitives` is not in the packed client's module seed, so importing it breaks the bundle. Keyboard operability, focus rings from the token layer, 24px minimum targets (44px on coarse pointers), no colour-only status (every pill carries text and a dot), inline SVG only, and every component usable at 390px.

## State protection

`controller.ts` owns wire-derived state: fixed query snapshots and cursors, authorization epochs, connection generations and pending operation keys. The renderer turns its observable into `useWorkspace` through the supported hook compartment; components receive plain actions, not a Cordis Context. `session-scope.ts` builds one controller per session id, and `panel/session-source.ts` acquires it on the first subscriber and releases it on the last, so a closed tab leaves no watch, no catalogue read and no request in flight. The Remote stays one global connection: DSH gives plugins no per-session RPC, so only the state is keyed.

- Scope change, connection loss, authorization stream change, revocation and disposal invalidate obsolete responses; a late reply cannot restore cleared content.
- A changed head is a refresh notice, never a silently mixed snapshot.
- An ambiguous write keeps its operation key and requires a receipt read before another write.
- Material preview is text and headings only: HTML, scripts, event handlers and remote images are never executed or fetched. Downloads are `application/octet-stream` Blob URLs, never rendered in the origin.
- Partial pages show their reason and keep continuation visible instead of claiming completeness.
- A missing injected face is stated, not faked: with no page views the shell renders its own placeholder per segment, and with no owner surface the sheet says the forms are not part of this build.

## Bundle shape

The browser bundle must be CJS inside the official lazy `window.__ModuleLoader__.load({id, factory})` wrapper, with `react` and `react/jsx-runtime` external to the platform seed. Set Bun `jsx: { runtime: "automatic", development: false }`: the native platform does not seed `react/jsx-dev-runtime`. The package's `./client` export and `dsh.client.platform: "web"` are owned by the packer. The manifest's `dsh.client.inject` edges are informational — the Host does not derive load order from them — so the `dsh-client-ui-sidebar` edge in that list does not make this plugin a sidebar contribution.

## Two gates, and what each proves

**`verify-browser.ts` — component gate.** `--package --runtime --slots --browser --output`, all required. It extracts the supplied installable package, loads its real `./client` export into the published renderer, module system and slots, and answers the Remote from deterministic fixtures across two sessions (one bound, one unbound). It proves the plugin's contribution and the pane's behaviour — 17 checks: the entry's id, its order after the fixture's stand-in `chat`, and its label read back from the strip; selecting another tab unmounts the pane rather than hiding it; derivation selects exactly the session's project; a stated `none` renders the unbound owner state while a `several` binding refuses attribution; the ambiguous picker resolves to `bound`; all four segments open by real pointer click as one radiogroup with four scopes and one checked; untrusted HTML stays inert text with no `<img>` and no script execution; original bytes go through a fixed-revision bytes query; the decision block is present, inert, and explains why; the environment ledger is read, previewed, reviewed and applied with its own revision, no `project_id` and the exact `expected_native_revision`; the owner form's submit keeps `expected_revision` and a non-empty `operation_id`; revocation and connection loss clear cached state and disable management; unload removes the entry while the stand-in tab survives. There is no skip and no source-bundle fallback: if the page views are absent from the build, the record checks become an explicit `NOT RUN` line rather than a silent omission.

What it does not prove: the Host's own chrome. The fixture declares its own tab strip, because the real strip, its pin store and its More menu live in `dsh-client-ui-conversation`, whose `require` list names packages this install does not contain. The strip renders nothing below two tabs, so the fixture registers a stand-in `chat` at order 0 — which is what makes "ordered after chat" assertable, and also why the real neighbours are invisible here. Pinning and folding into More are therefore untested.

**`verify-auth.ts` — authenticated gate.** `--connection <connection.json> --browser <chrome> --output <dir>`; `--served-only` runs only the phases that need no browser binary and always exits non-zero with `PARTIAL`.

- `connection.json` is written by the product serve driver: `{ origin, browserCookieFile, apiCookieFile, packageRoot, projectId, head, headSource }`. The gate reads cookies with the installed package's own `lib/cookie-jar.mjs`, so it accepts exactly the shapes the shipped CLI accepts.
- Phases: (1) authenticated Remote over the installed transport — owner catalogue and a pinned read; (2) served Client — the Host's own page, its boot manifest composing `dsh-ensemble`, the bundle it serves with a code hash equal to the installed `client.js`, and the credential-role check that the API cookie is rejected by the page; (3) the browser phase — the Host's page, its boot modals dismissed by real pointer click, the pane opened by clicking the `Ensemble` tab inside `[data-conversation-tabs]` and asserting `aria-selected` before the pane, then a real project read, one owner write through review → submit, and cookie revocation dropping cached state and disabling submission.
- Exit codes are a contract: `0` every phase passed; `1` **product failure** (a real check failed, or `--served-only` ran); `2` **prerequisite** (no handoff, no cookie, no browser, Host unreachable). `gate-failure.ts` is the classifier, so a provisioning gap is never reported as a product bug and a product bug is never excused as a provisioning gap.

How the pane is opened was renegotiated for the tab (`9fcb672`). The rest of the browser phase still anchors on the previous pane's furniture (`Projects & access`, `Current work`, a project `<select>` in our own header) and no run of this gate is recorded against the current rewrite; it needs a live `dsh` CLI and a browser. Treat its pass as unproven until one exists.

Environment for the browser process only: `ENSEMBLE_BROWSER_LIBRARIES` (LD_LIBRARY_PATH), `ENSEMBLE_BROWSER_FONTCONFIG`; `ENSEMBLE_BROWSER_EXECUTABLE` may replace `--browser`. No credential is printed or written to the output.

## Tests

`bun test adapters/dsh/client/` — controller behaviour, wire decoding, the per-session derivation and its refusals, the per-session controller registry, the pure page helpers, the argv/handoff/cookie refusals of the authenticated gate, the gate's failure classification, the served-manifest/bundle reader (including the exact delivery trailer it must and must not strip), and the Workspace-choice reader. The gates' pass paths are not unit-tested: without a live Host and a browser the only honest outcomes are "prerequisite missing" and "check failed", and a test that faked a pass would be the mock-as-evidence these gates exist to replace.
