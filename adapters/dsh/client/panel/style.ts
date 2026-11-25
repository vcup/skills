/**
 * The pane's own furniture CSS, plus the one place the stylesheet is installed.
 *
 * Two layers, deliberately kept apart: `ui/tokens.ts` owns the `--ens-*` token vocabulary and
 * the component classes (`ens-btn`, `ens-banner`, `ens-seg`, …); this file owns only the
 * *shell* geometry those components sit in — the 30px pane header, the 34px segment row, the
 * banner stack, the 300px master / fluid inspector split, the compact status line and the
 * full-pane state cards. It is not a second design system: every rule below is expressed in
 * `--ens-*` variables, so a token change moves the shell with it.
 *
 * WHY ONE MODULE-LEVEL `<style>` AND NOT ONE PER PANEL: the tab exists once per session, so a
 * `<style>` rendered by the component would put an identical stylesheet in the document once
 * per open session, and the browser would re-parse each of them. `ensureEnsembleStyle()` writes
 * one element per document, keyed by a marker attribute, and is a no-op afterwards. It is the
 * same shape the Host itself uses for its injected stylesheets
 * (`packages/client/web/src/apply-injections.ts`), and it is safe under React StrictMode
 * because the element is keyed by an attribute rather than by a ref or a module boolean.
 *
 * No CSS import: a `.css` import makes Bun emit a second build output and the packer hard-fails
 * on `outputs.length !== 1` (implementer-brief.md §2.1). This is a TS string.
 *
 * @module adapters/dsh/client/panel/style
 */
import { ENSEMBLE_CSS } from "../ui/tokens.ts";

/** Marker attribute identifying the plugin's own stylesheet element. */
const STYLE_MARKER = "data-ensemble-styles";

/**
 * Pane furniture. Scoped under `.ensemble-workspace` for the same reason the token sheet is:
 * the tab is a guest inside the Host's conversation pane and must not style anything else.
 */
export const SHELL_CSS = String.raw`
/* ---- the pane is a column: header, segments, banners, body, status ---- */
.ensemble-workspace.ens-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.ensemble-workspace .ens-shell-pane {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  width: 100%;
  /* The pane caps and centres in a wide conversation pane: a 1440px master list is a
   * scanning disaster (direction-c-tab.md §6), so this is a deliberate ceiling, not a bug. */
  max-width: 1080px;
  margin-inline: auto;
}

/* ---- pane header (30px, content-quiet) ---- */
.ensemble-workspace .ens-shell-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--ens-space-3);
  min-height: 30px;
  padding-inline: var(--ens-space-4);
  /* Honour the host's leading clearance the way its own header does, but never go below the
   * pane's own gutter (impl-design-system's instruction for this row). */
  padding-inline-start: max(var(--ens-space-4), calc(var(--dsh-frame-leading-clearance, 0px) - 20px));
  border-bottom: 1px solid var(--ens-border);
}
.ensemble-workspace .ens-shell-derived {
  display: inline-flex;
  align-items: center;
  gap: var(--ens-space-2);
  min-width: 0;
  max-width: 100%;
  font-family: var(--ens-font-mono);
  font-size: 11.5px;
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-shell-derived svg { flex: none; color: var(--ens-text-3); }
.ensemble-workspace .ens-shell-derived > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ensemble-workspace .ens-shell-head-gap { margin-inline-start: auto; }

/* ---- segment row (34px; the control itself is the 28px .ens-seg) ---- */
.ensemble-workspace .ens-shell-segrow {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--ens-space-3);
  min-height: 34px;
  padding-inline: var(--ens-space-4);
  border-bottom: 1px solid var(--ens-border);
  overflow-x: auto;
  overscroll-behavior-x: contain;
}
.ensemble-workspace .ens-shell-segrow .ens-seg { flex: none; }

/* ---- banner slot: stacked, one action each, never two competing CTAs ---- */
.ensemble-workspace .ens-shell-banners {
  flex: none;
  display: grid;
  gap: var(--ens-space-3);
  padding: var(--ens-space-3) var(--ens-space-4) 0;
}
.ensemble-workspace .ens-shell-banners:empty { display: none; }

/* ---- body: master list + inspector, or one full-pane state ---- */
.ensemble-workspace .ens-shell-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  overflow: hidden;
}
@media (min-width: 820px) {
  .ensemble-workspace .ens-shell-body[data-body="split"] { grid-template-columns: 300px minmax(0, 1fr); }
}
.ensemble-workspace .ens-shell-master {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  border-inline-end: 1px solid var(--ens-border);
  background: var(--ens-surface);
}
.ensemble-workspace .ens-shell-inspector { min-width: 0; min-height: 0; overflow: auto; }

/* Cached rows stay on screen while the archive is unreachable, visibly demoted. */
.ensemble-workspace .ens-shell-cached { opacity: .6; }

/* ---- compact status line (only where a revision is a binding fact) ---- */
.ensemble-workspace .ens-shell-status {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--ens-space-3);
  min-height: 26px;
  padding-inline: var(--ens-space-4);
  border-top: 1px solid var(--ens-border);
  font-size: 11.5px;
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-shell-status code {
  font-family: var(--ens-font-mono);
  font-size: 11px;
  color: var(--ens-text-3);
}

/* ---- full-pane states (no-workspace, unbound, unsupported, ambiguous, bootstrap) ---- */
.ensemble-workspace .ens-shell-state {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--ens-space-4);
  padding: var(--ens-space-6) var(--ens-space-5);
  overflow: auto;
}
.ensemble-workspace .ens-shell-card {
  width: min(640px, 100%);
  margin-inline: auto;
  display: grid;
  gap: var(--ens-space-4);
  padding: var(--ens-space-5);
  border: 1px solid var(--ens-border);
  border-radius: var(--ens-radius-2);
  background: var(--ens-surface);
}
.ensemble-workspace .ens-shell-card h2 { font: var(--ens-type-page); margin: 0; }
.ensemble-workspace .ens-shell-card p { margin: 0; font: var(--ens-type-cell); }
.ensemble-workspace .ens-shell-actions { display: flex; flex-wrap: wrap; gap: var(--ens-space-3); }
.ensemble-workspace .ens-shell-facts { display: grid; grid-template-columns: minmax(96px, 160px) minmax(0, 1fr); gap: var(--ens-space-2) var(--ens-space-4); align-items: baseline; }
.ensemble-workspace .ens-shell-facts dt { font: var(--ens-type-label); text-transform: uppercase; letter-spacing: .04em; color: var(--ens-text-3); }
.ensemble-workspace .ens-shell-facts dd { margin: 0; font: var(--ens-type-cell); overflow-wrap: anywhere; }

/* ---- the ambiguous-project picker: the one legitimate choice in this pane ---- */
.ensemble-workspace .ens-shell-choice { display: grid; gap: var(--ens-space-2); margin: 0; padding: 0; border: 0; }
.ensemble-workspace .ens-shell-choice legend { padding: 0; font: var(--ens-type-label); color: var(--ens-text-2); }
.ensemble-workspace .ens-shell-choice label {
  display: flex;
  align-items: center;
  gap: var(--ens-space-3);
  min-height: var(--ens-row-h);
  padding-inline: var(--ens-space-3);
  border: 1px solid var(--ens-border);
  border-radius: var(--ens-radius-2);
  background: var(--ens-bg);
  font: var(--ens-type-cell);
  cursor: pointer;
}
.ensemble-workspace .ens-shell-choice label:hover { background: var(--ens-hover); }
.ensemble-workspace .ens-shell-choice input { flex: none; }
.ensemble-workspace .ens-shell-choice code { font-family: var(--ens-font-mono); font-size: 11px; color: var(--ens-text-3); }

/* ---- placeholder body for a segment whose page view is not in this build ---- */
.ensemble-workspace .ens-shell-placeholder { padding: var(--ens-space-6) var(--ens-space-5); }

/* 390px: the master column stacks above the inspector and the segment row scrolls sideways. */
@media (max-width: 480px) {
  .ensemble-workspace .ens-shell-head { padding-inline: var(--ens-space-3); }
  .ensemble-workspace .ens-shell-segrow { padding-inline: var(--ens-space-3); }
  .ensemble-workspace .ens-shell-banners { padding-inline: var(--ens-space-3); }
  .ensemble-workspace .ens-shell-status { padding-inline: var(--ens-space-3); }
  .ensemble-workspace .ens-shell-master { border-inline-end: 0; border-bottom: 1px solid var(--ens-border); }
  .ensemble-workspace .ens-shell-state { padding: var(--ens-space-5) var(--ens-space-3); }
  .ensemble-workspace .ens-shell-facts { grid-template-columns: minmax(0, 1fr); }
}
`;

/**
 * Install the plugin's stylesheet once per document.
 *
 * Idempotent by construction: the element is looked up by a marker attribute rather than by a
 * module-level boolean, so a second panel instance or a Hot-Reload remount still ends up with
 * exactly one copy, and a page that tears the element out gets it back on the next mount.
 *
 * Called from an effect rather than at module scope so that importing this module in a
 * non-DOM process (a test runner, the packer) costs nothing and touches nothing.
 *
 * @returns nothing; the caller does not own the element's lifetime.
 */
export function ensureEnsembleStyle(): void {
  if (typeof document === "undefined") return;
  if (document.querySelector(`style[${STYLE_MARKER}]`) !== null) return;
  const style = document.createElement("style");
  style.setAttribute(STYLE_MARKER, "");
  style.textContent = `${ENSEMBLE_CSS}\n${SHELL_CSS}`;
  document.head.appendChild(style);
}
