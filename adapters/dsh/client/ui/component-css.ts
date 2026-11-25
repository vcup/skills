/**
 * Ensemble component stylesheet — every rule the primitives and the shell compose on
 * top of the token vocabulary in ./tokens.ts. Concatenated into the single
 * `ENSEMBLE_CSS` string by tokens.ts (one build output, one `<style>`; see the header
 * there for why).
 *
 * The LEGACY COMPATIBILITY LAYER at the bottom still has live consumers in files this
 * agent must not edit (grep-verified 2026-11-25): environment.tsx, fields.tsx,
 * record-cards.tsx, workspace.tsx, verify-auth.ts and verify-fresh-journey.ts use the
 * `ensemble-*` class names (ensemble-card, ensemble-muted, ensemble-banner, …). This
 * layer is deleted when those files finish their rewrite — every consumer is named
 * here so the deletion is one grep away.
 */
export const ENSEMBLE_COMPONENT_CSS = String.raw`
/* The gate-anchored bordered content block (implementer-brief.md §2.6). */
.ensemble-workspace .ensemble-card {
  border: 1px solid var(--ens-border);
  border-radius: var(--ens-radius-2);
  padding: var(--ens-space-4) var(--ens-space-5);
  background: var(--ens-surface);
  overflow-wrap: anywhere;
}
.ensemble-workspace .ensemble-muted { color: var(--ens-text-2); }

/* ============================================================
   Buttons
   ============================================================ */
.ensemble-workspace .ens-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--ens-space-2);
  font: 500 12.5px/1 var(--ens-font-ui);
  border: 1px solid transparent;
  border-radius: var(--ens-radius-1);
  cursor: pointer;
  min-height: 32px;
  padding: 0 var(--ens-space-4);
  transition: background-color var(--ens-t-fast) var(--ens-ease),
              border-color var(--ens-t-fast) var(--ens-ease),
              color var(--ens-t-fast) var(--ens-ease);
  white-space: nowrap;
}
.ensemble-workspace .ens-btn--sm { min-height: 24px; padding: 0 var(--ens-space-3); font-size: 12px; }
.ensemble-workspace .ens-btn--md { min-height: 32px; }
.ensemble-workspace .ens-btn:disabled,
.ensemble-workspace .ens-btn[aria-disabled="true"] {
  cursor: not-allowed;
  opacity: .55;
}
.ensemble-workspace .ens-btn--primary {
  background: var(--ens-accent-fill);
  color: var(--ens-accent-text);
  border-color: var(--ens-accent-fill);
}
.ensemble-workspace .ens-btn--primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ens-accent-fill) 88%, var(--ens-text));
}
.ensemble-workspace .ens-btn--secondary {
  background: var(--ens-overlay);
  color: var(--ens-text);
  border-color: var(--ens-border-strong);
}
.ensemble-workspace .ens-btn--secondary:hover:not(:disabled) { background: var(--ens-hover); }
.ensemble-workspace .ens-btn--ghost {
  background: transparent;
  color: var(--ens-text);
}
.ensemble-workspace .ens-btn--ghost:hover:not(:disabled) { background: var(--ens-hover); }
.ensemble-workspace .ens-btn--danger {
  background: transparent;
  color: var(--ens-danger-ink);
  border-color: var(--ens-danger);
}
.ensemble-workspace .ens-btn--danger:hover:not(:disabled) { background: var(--ens-danger-bg); }
.ensemble-workspace .ens-btn__spinner {
  width: 12px;
  height: 12px;
  flex: none;
  animation: ens-spin 900ms linear infinite;
}
@keyframes ens-spin { to { transform: rotate(360deg); } }

/* 24px minimum everywhere; 44px on coarse pointers (thumbs, not cursors). */
@media (pointer: coarse) {
  .ensemble-workspace .ens-btn { min-height: 44px; }
  .ensemble-workspace .ens-icon-btn { min-width: 44px; min-height: 44px; }
  .ensemble-workspace .ens-input,
  .ensemble-workspace .ens-textarea,
  .ensemble-workspace .ens-select { min-height: 44px; }
}

.ensemble-workspace .ens-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex: none;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--ens-radius-1);
  background: transparent;
  color: var(--ens-text-2);
  cursor: pointer;
  transition: background-color var(--ens-t-fast) var(--ens-ease), color var(--ens-t-fast) var(--ens-ease);
}
.ensemble-workspace .ens-icon-btn:hover:not(:disabled) { background: var(--ens-hover); color: var(--ens-text); }
.ensemble-workspace .ens-icon-btn:disabled { opacity: .55; cursor: not-allowed; }
.ensemble-workspace .ens-icon-btn svg { width: 16px; height: 16px; }

/* ============================================================
   Toolbar
   ============================================================ */
.ensemble-workspace .ens-toolbar,
.ensemble-workspace .ensemble-toolbar {
  display: flex;
  align-items: center;
  gap: var(--ens-space-3);
  flex-wrap: wrap;
  min-height: var(--ens-row-tall);
}

/* ============================================================
   Forms
   ============================================================ */
.ensemble-workspace .ens-field {
  display: grid;
  gap: var(--ens-space-2);
  align-content: start;
}
.ensemble-workspace .ens-field__label {
  font: var(--ens-type-label);
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--ens-text-2);
  display: inline-flex;
  align-items: baseline;
  gap: var(--ens-space-2);
}
.ensemble-workspace .ens-field__required {
  color: var(--ens-warn-ink);
  font-weight: 700;
}
.ensemble-workspace .ens-field__help,
.ensemble-workspace .ens-field__error {
  font: 400 12px/1.5 var(--ens-font-ui);
  max-width: 60ch;
}
.ensemble-workspace .ens-field__help { color: var(--ens-text-2); }
.ensemble-workspace .ens-field__error {
  color: var(--ens-danger-ink);
  display: inline-flex;
  align-items: baseline;
  gap: var(--ens-space-2);
}
.ensemble-workspace .ens-field__error svg { width: 12px; height: 12px; flex: none; translate: 0 1px; }

.ensemble-workspace .ens-input,
.ensemble-workspace .ens-textarea,
.ensemble-workspace .ens-select {
  font: var(--ens-type-body);
  color: var(--ens-text);
  background: var(--ens-overlay);
  border: 1px solid var(--ens-border);
  border-radius: var(--ens-radius-1);
  min-height: var(--ens-row-tall);
  padding: var(--ens-space-2) var(--ens-space-3);
  width: 100%;
  transition: border-color var(--ens-t-fast) var(--ens-ease), background-color var(--ens-t-fast) var(--ens-ease);
}
.ensemble-workspace .ens-input:hover:not(:disabled),
.ensemble-workspace .ens-textarea:hover:not(:disabled),
.ensemble-workspace .ens-select:hover:not(:disabled) { border-color: var(--ens-text-3); }
.ensemble-workspace .ens-input:disabled,
.ensemble-workspace .ens-textarea:disabled,
.ensemble-workspace .ens-select:disabled {
  color: var(--ens-text-2);
  background: var(--ens-raised);
  cursor: not-allowed;
}
.ensemble-workspace .ens-input[aria-invalid="true"],
.ensemble-workspace .ens-textarea[aria-invalid="true"],
.ensemble-workspace .ens-select[aria-invalid="true"] {
  border-color: var(--ens-danger);
  background: var(--ens-danger-bg);
}
.ensemble-workspace .ens-input::placeholder,
.ensemble-workspace .ens-textarea::placeholder { color: var(--ens-text-3); }
.ensemble-workspace .ens-textarea { min-height: 88px; resize: vertical; }
.ensemble-workspace .ens-select { appearance: none; padding-inline-end: var(--ens-space-6); }

/* Checkbox group: a real fieldset/legend pair. */
.ensemble-workspace .ens-cbg {
  border: 1px solid var(--ens-border);
  border-inline-start: 3px solid var(--ens-accent);
  border-radius: var(--ens-radius-2);
  padding: var(--ens-space-3) var(--ens-space-4);
  margin: 0;
  display: grid;
  gap: var(--ens-space-3);
}
.ensemble-workspace .ens-cbg--delegable { border-inline-start-color: var(--ens-idle); }
.ensemble-workspace .ens-cbg__legend {
  font: var(--ens-type-section);
  padding: 0;
  float: left;
  width: 100%;
}
.ensemble-workspace .ens-cbg__caption {
  font: 400 12px/1.5 var(--ens-font-ui);
  color: var(--ens-text-2);
  clear: both;
}
.ensemble-workspace .ens-cbg__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 140px), 1fr));
  gap: var(--ens-space-2) var(--ens-space-5);
  clear: both;
}
.ensemble-workspace .ens-cbg__opt {
  display: flex;
  align-items: center;
  gap: var(--ens-space-2);
  min-height: 24px;
  font: var(--ens-type-cell);
  cursor: pointer;
}
.ensemble-workspace .ens-cbg__opt input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--ens-accent);
  flex: none;
}
.ensemble-workspace .ens-cbg__opt input:disabled { cursor: not-allowed; }
.ensemble-workspace .ens-cbg__opt--disabled { color: var(--ens-text-3); cursor: not-allowed; }

/* ============================================================
   Segmented control
   ============================================================ */
/* 28px pill-group; the checked radio is visually hidden but focusable, so the browser
 * gives us roving arrow-key navigation for free. */
.ensemble-workspace .ens-seg {
  display: inline-flex;
  align-items: center;
  gap: var(--ens-space-1);
  background: var(--ens-raised);
  border-radius: var(--ens-radius-2);
  padding: var(--ens-space-1);
  min-height: 28px;
}
.ensemble-workspace .ens-seg__input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  margin: 0;
  pointer-events: none;
}
.ensemble-workspace .ens-seg__label {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 0 var(--ens-space-3);
  border-radius: var(--ens-radius-1);
  border: 1px solid transparent;
  font: 500 12.5px/1 var(--ens-font-ui);
  color: var(--ens-text-2);
  cursor: pointer;
  white-space: nowrap;
  transition: background-color var(--ens-t-fast) var(--ens-ease), color var(--ens-t-fast) var(--ens-ease);
}
.ensemble-workspace .ens-seg__label:hover { background: var(--ens-hover); color: var(--ens-text); }
.ensemble-workspace .ens-seg__input:checked + .ens-seg__label {
  background: var(--ens-overlay);
  border-color: var(--ens-border);
  color: var(--ens-text);
  font-weight: 500;
}
.ensemble-workspace .ens-seg__input:focus-visible + .ens-seg__label {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4E8DF5));
  outline-offset: 1px;
}

/* ============================================================
   Tab-strip tabs (underline location markers, not boxed buttons)
   ============================================================ */
.ensemble-workspace .ens-tab {
  appearance: none;
  background: none;
  border: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  min-height: var(--ens-row-h);
  padding: 0 var(--ens-space-2);
  font: 500 13px/1 var(--ens-font-ui);
  color: var(--ens-text-2);
  cursor: pointer;
}
.ensemble-workspace .ens-tab::after {
  content: "";
  position: absolute;
  left: var(--ens-space-2);
  right: var(--ens-space-2);
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: transparent;
}
.ensemble-workspace .ens-tab:hover { color: var(--ens-text); }
.ensemble-workspace .ens-tab[aria-selected="true"],
.ensemble-workspace .ens-tab[aria-current="page"] {
  color: var(--ens-accent-ink);
}
.ensemble-workspace .ens-tab[aria-selected="true"]::after,
.ensemble-workspace .ens-tab[aria-current="page"]::after {
  background: var(--ens-accent);
}
.ensemble-workspace .ensemble-tabs {
  display: flex;
  align-items: center;
  gap: var(--ens-space-3);
  flex-wrap: wrap;
  border-bottom: 1px solid var(--ens-border);
}

/* ============================================================
   Status pills — text + dot, never colour alone
   ============================================================ */
.ensemble-workspace .ens-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--ens-space-2);
  min-height: 20px;
  padding: 1px var(--ens-space-3);
  border-radius: var(--ens-radius-3);
  font: 500 11px/1.3 var(--ens-font-ui);
  border: 1px solid transparent;
  white-space: nowrap;
}
.ensemble-workspace .ens-pill__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex: none;
}
.ensemble-workspace .ens-pill[data-tone="ok"]      { color: var(--ens-ok-ink); background: var(--ens-ok-bg); }
.ensemble-workspace .ens-pill[data-tone="warn"]    { color: var(--ens-warn-ink); background: var(--ens-warn-bg); }
.ensemble-workspace .ens-pill[data-tone="danger"]  { color: var(--ens-danger-ink); background: var(--ens-danger-bg); }
.ensemble-workspace .ens-pill[data-tone="info"]    { color: var(--ens-info-ink); background: var(--ens-info-bg); }
.ensemble-workspace .ens-pill[data-tone="idle"]    { color: var(--ens-text-2); background: var(--ens-idle-bg); }
.ensemble-workspace .ens-pill[data-tone="neutral"] { color: var(--ens-text-2); background: transparent; border-color: var(--ens-border); }
.ensemble-workspace .ens-pill--plain { background: transparent; border-color: transparent; padding-inline-start: 0; }
/* Legacy alias kept working for the render layer's existing markup. */
.ensemble-workspace .ensemble-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--ens-space-2);
  min-height: 20px;
  padding: 1px var(--ens-space-3);
  border-radius: var(--ens-radius-3);
  font: 500 11px/1.3 var(--ens-font-ui);
  color: var(--ens-text-2);
  background: var(--ens-idle-bg);
}

/* ============================================================
   Banners — 3px left rule, glyph, name, one sentence, ONE action
   ============================================================ */
.ensemble-workspace .ens-banner,
.ensemble-workspace .ensemble-banner {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--ens-space-2) var(--ens-space-3);
  border: 1px solid var(--ens-border);
  border-inline-start: 3px solid var(--ens-idle);
  border-radius: var(--ens-radius-2);
  background: var(--ens-surface);
  padding: var(--ens-space-3) var(--ens-space-4);
  margin: var(--ens-space-3) 0;
  overflow-wrap: anywhere;
}
.ensemble-workspace .ens-banner__glyph {
  color: var(--ens-text-2);
  translate: 0 2px;
}
.ensemble-workspace .ens-banner__glyph svg { width: 14px; height: 14px; display: block; }
.ensemble-workspace .ens-banner__title {
  font: 600 12.5px/1.4 var(--ens-font-ui);
  grid-column: 2;
}
.ensemble-workspace .ens-banner__body {
  grid-column: 2;
  font: var(--ens-type-cell);
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-banner__actions {
  grid-column: 2;
  display: flex;
  gap: var(--ens-space-3);
  flex-wrap: wrap;
}
.ensemble-workspace .ens-banner[data-severity="info"] {
  border-inline-start-color: var(--ens-info-ink);
  background: var(--ens-info-bg);
}
.ensemble-workspace .ens-banner[data-severity="info"] .ens-banner__glyph { color: var(--ens-info-ink); }
.ensemble-workspace .ens-banner[data-severity="success"] {
  border-inline-start-color: var(--ens-ok);
  background: var(--ens-ok-bg);
}
.ensemble-workspace .ens-banner[data-severity="success"] .ens-banner__glyph { color: var(--ens-ok-ink); }
.ensemble-workspace .ens-banner[data-severity="warn"] {
  border-inline-start-color: var(--ens-warn);
  background: var(--ens-warn-bg);
}
.ensemble-workspace .ens-banner[data-severity="warn"] .ens-banner__glyph { color: var(--ens-warn-ink); }
.ensemble-workspace .ens-banner[data-severity="danger"] {
  border-inline-start-color: var(--ens-danger);
  background: var(--ens-danger-bg);
}
.ensemble-workspace .ens-banner[data-severity="danger"] .ens-banner__glyph { color: var(--ens-danger-ink); }
/* unknown shares the warn language (an unresolved write is a caution), with a distinct name. */
.ensemble-workspace .ens-banner[data-severity="unknown"] {
  border-inline-start-color: var(--ens-warn);
  background: var(--ens-warn-bg);
}
.ensemble-workspace .ens-banner[data-severity="unknown"] .ens-banner__glyph { color: var(--ens-warn-ink); }

/* ============================================================
   Table
   ============================================================ */
.ensemble-workspace .ens-table {
  width: 100%;
  border-collapse: collapse;
  font: var(--ens-type-cell);
}
.ensemble-workspace .ens-table caption {
  text-align: start;
  font: var(--ens-type-label);
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--ens-text-2);
  padding: var(--ens-space-2) 0;
}
.ensemble-workspace .ens-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--ens-surface);
  border-bottom: 1px solid var(--ens-border);
  font: var(--ens-type-label);
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--ens-text-2);
  text-align: start;
  padding: var(--ens-space-2) var(--ens-space-3);
  white-space: nowrap;
}
.ensemble-workspace .ens-table tbody td {
  border-bottom: 1px solid var(--ens-border);
  padding: var(--ens-space-2) var(--ens-space-3);
  vertical-align: middle;
  overflow-wrap: anywhere;
}
.ensemble-workspace .ens-table tbody tr:hover { background: var(--ens-hover); }
.ensemble-workspace .ens-table tbody tr[aria-selected="true"] {
  background: color-mix(in srgb, var(--ens-accent) 8%, transparent);
  box-shadow: inset 2px 0 0 var(--ens-accent);
}
.ensemble-workspace .ens-table [data-align="end"] { text-align: end; font-variant-numeric: tabular-nums; }

/* ============================================================
   Definition list — a REAL <dl>; the old dl { display: contents }
   is deliberately gone (implementer-brief.md trap #2).
   ============================================================ */
.ensemble-workspace .ens-dl {
  display: grid;
  grid-template-columns: minmax(96px, 140px) minmax(0, 1fr);
  gap: var(--ens-space-2) var(--ens-space-4);
  margin: 0;
  align-items: baseline;
}
.ensemble-workspace .ens-dl dt {
  font: var(--ens-type-label);
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-dl dd {
  margin: 0;
  font: var(--ens-type-cell);
  overflow-wrap: anywhere;
}
/* Legacy alias: the render layer's key/value rows. */
.ensemble-workspace .ensemble-meta {
  display: grid;
  grid-template-columns: minmax(100px, 180px) minmax(0, 1fr);
  gap: var(--ens-space-2) var(--ens-space-4);
  align-items: baseline;
}
.ensemble-workspace .ensemble-meta dt { color: var(--ens-text-2); font: var(--ens-type-label); letter-spacing: .04em; text-transform: uppercase; }
.ensemble-workspace .ensemble-meta dd { margin: 0; overflow-wrap: anywhere; }

/* ============================================================
   Disclosure
   ============================================================ */
.ensemble-workspace .ens-disclosure {
  border: 1px solid var(--ens-border);
  border-radius: var(--ens-radius-2);
  background: var(--ens-surface);
}
.ensemble-workspace .ens-disclosure__summary {
  display: flex;
  align-items: center;
  gap: var(--ens-space-3);
  min-height: var(--ens-row-h);
  padding: 0 var(--ens-space-4);
  font: 500 12.5px/1.4 var(--ens-font-ui);
  color: var(--ens-text);
  cursor: pointer;
  list-style: none;
  user-select: none;
}
.ensemble-workspace .ens-disclosure__summary::-webkit-details-marker { display: none; }
.ensemble-workspace .ens-disclosure__summary:hover { background: var(--ens-hover); }
.ensemble-workspace .ens-disclosure__chevron { flex: none; color: var(--ens-text-2); transition: transform var(--ens-t-fast) var(--ens-ease); }
.ensemble-workspace .ens-disclosure__chevron svg { width: 12px; height: 12px; display: block; }
.ensemble-workspace .ens-disclosure[open] .ens-disclosure__chevron { transform: rotate(90deg); }
.ensemble-workspace .ens-disclosure__body {
  padding: var(--ens-space-3) var(--ens-space-4);
  border-top: 1px solid var(--ens-border);
  font: var(--ens-type-cell);
  overflow-wrap: anywhere;
}
.ensemble-workspace .ensemble-advanced {
  border: 1px dashed var(--ens-border);
  border-radius: var(--ens-radius-2);
  padding: var(--ens-space-2) var(--ens-space-3);
}
.ensemble-workspace .ensemble-advanced summary { cursor: pointer; color: var(--ens-text-2); }

/* ============================================================
   Sheet (side panel, rendered in place — portal-free)
   ============================================================ */
/* The Sheet fills its nearest positioned ancestor: the CALLER must wrap <Sheet/> in a
 * positioned container (the pane, or a sized overlay wrapper). A static/relative root
 * with only absolute children would collapse to zero height — found by the render loop. */
.ensemble-workspace .ens-sheet-root {
  position: absolute;
  inset: 0;
}
.ensemble-workspace .ens-sheet-backdrop {
  position: absolute;
  inset: 0;
  background: var(--ens-backdrop);
  z-index: 30;
}
.ensemble-workspace .ens-sheet {
  position: absolute;
  top: 0;
  bottom: 0;
  inset-inline-end: 0;
  width: min(520px, 100%);
  background: var(--ens-overlay);
  border-inline-start: 1px solid var(--ens-border);
  border-radius: var(--ens-radius-sheet) 0 0 var(--ens-radius-sheet);
  box-shadow: var(--ens-shadow-overlay);
  z-index: 31;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: ens-sheet-in var(--ens-t-panel) var(--ens-ease);
}
@keyframes ens-sheet-in {
  from { transform: translateX(8px); opacity: 0; }
  to   { transform: translateX(0); opacity: 1; }
}
[dir="rtl"] .ensemble-workspace .ens-sheet { animation-name: ens-sheet-in-rtl; }
@keyframes ens-sheet-in-rtl {
  from { transform: translateX(-8px); opacity: 0; }
  to   { transform: translateX(0); opacity: 1; }
}
.ensemble-workspace .ens-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ens-space-3);
  min-height: var(--ens-row-tall);
  padding: var(--ens-space-3) var(--ens-space-4);
  border-bottom: 1px solid var(--ens-border);
}
.ensemble-workspace .ens-sheet__title { font: var(--ens-type-section); margin: 0; }
.ensemble-workspace .ens-sheet__body {
  flex: 1;
  overflow: auto;
  padding: var(--ens-space-4);
  display: grid;
  gap: var(--ens-space-4);
  align-content: start;
}
.ensemble-workspace .ens-sheet__foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--ens-space-3);
  flex-wrap: wrap;
  padding: var(--ens-space-3) var(--ens-space-4);
  border-top: 1px solid var(--ens-border);
  background: var(--ens-surface);
}

/* ============================================================
   Empty state / Skeleton
   ============================================================ */
.ensemble-workspace .ens-empty {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: var(--ens-space-2);
  min-height: 160px;
  padding: var(--ens-space-6);
  text-align: center;
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-empty__icon { color: var(--ens-text-3); margin-block-end: var(--ens-space-2); }
.ensemble-workspace .ens-empty__icon svg { width: 28px; height: 28px; display: block; }
.ensemble-workspace .ens-empty__title { font: var(--ens-type-section); color: var(--ens-text); margin: 0; }
.ensemble-workspace .ens-empty__body { font: var(--ens-type-cell); max-width: 44ch; margin: 0; }

.ensemble-workspace .ens-skeleton {
  display: grid;
  gap: var(--ens-space-3);
  padding: var(--ens-space-2) 0;
}
.ensemble-workspace .ens-skeleton__row {
  height: var(--ens-row-h);
  border-radius: var(--ens-radius-1);
  background: linear-gradient(90deg, var(--ens-raised) 25%, var(--ens-hover) 50%, var(--ens-raised) 75%);
  background-size: 200% 100%;
  animation: ens-shimmer 1.2s ease infinite;
}
@keyframes ens-shimmer {
  from { background-position: 200% 0; }
  to   { background-position: -200% 0; }
}

/* ============================================================
   Mono chip (ids, revisions) — click to copy
   ============================================================ */
.ensemble-workspace .ens-mono {
  display: inline-flex;
  align-items: center;
  gap: var(--ens-space-2);
  max-width: 100%;
  /* A copy chip is a control: it must clear the 24px target minimum even when the value it
     renders shrinks (measured at 8px wide in the audit chain before this rule). */
  min-width: 24px;
  min-height: 24px;
  padding: 1px var(--ens-space-2);
  border: none;
  border-radius: var(--ens-radius-1);
  background: var(--ens-code-bg);
  color: var(--ens-text);
  font: var(--ens-type-mono);
  cursor: copy;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: background-color var(--ens-t-fast) var(--ens-ease);
}
.ensemble-workspace .ens-mono:hover { background: var(--ens-hover); }
.ensemble-workspace .ens-mono svg { width: 12px; height: 12px; flex: none; color: var(--ens-text-3); }
.ensemble-workspace .ens-mono--wrap { white-space: normal; overflow-wrap: anywhere; }
.ensemble-workspace .ensemble-hex {
  font-family: var(--ens-font-mono);
  white-space: nowrap;
  overflow-wrap: normal;
  max-width: 100%;
  overflow-x: auto;
}
.ensemble-workspace .ensemble-copy { display: inline-flex; align-items: center; gap: var(--ens-space-2); max-width: 100%; min-width: 0; }
.ensemble-workspace .ensemble-copy-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 var(--ens-space-2);
  font: inherit;
  cursor: pointer;
  flex: 0 0 auto;
  border: 1px solid var(--ens-border);
  border-radius: var(--ens-radius-1);
  background: var(--ens-overlay);
  color: var(--ens-text);
}

/* ============================================================
   Legacy render-layer compatibility (fields.tsx / environment.tsx /
   record-cards.tsx keep these class names until they adopt primitives).
   ============================================================ */
.ensemble-workspace .ensemble-form { display: grid; gap: var(--ens-space-4); max-width: 780px; }
.ensemble-workspace .ensemble-field { display: grid; gap: var(--ens-space-2); }
.ensemble-workspace .ensemble-field-label { font: 500 12px/1.4 var(--ens-font-ui); color: var(--ens-text); }
.ensemble-workspace .ensemble-field-hint { color: var(--ens-text-2); font: 400 12px/1.5 var(--ens-font-ui); }
.ensemble-workspace .ensemble-required { color: var(--ens-warn-ink); }
.ensemble-workspace .ensemble-checkbox { display: flex; align-items: center; gap: var(--ens-space-2); min-height: 24px; }
.ensemble-workspace .ensemble-checkbox input { width: 16px; height: 16px; accent-color: var(--ens-accent); }
.ensemble-workspace .ensemble-rights { display: grid; gap: var(--ens-space-2); }
.ensemble-workspace .ensemble-rights legend { font-weight: 600; padding: 0; }
.ensemble-workspace .ensemble-rights-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
  gap: var(--ens-space-2) var(--ens-space-4);
}
.ensemble-workspace .ensemble-limits { display: grid; gap: var(--ens-space-3); }
.ensemble-workspace .ensemble-limit-control { display: flex; align-items: center; gap: var(--ens-space-2); }
.ensemble-workspace .ensemble-limit-control input { flex: 1; min-width: 0; }
.ensemble-workspace .ensemble-subject { display: grid; gap: var(--ens-space-2); }
.ensemble-workspace .ensemble-scope { display: flex; gap: var(--ens-space-2); align-items: center; flex-wrap: wrap; }
.ensemble-workspace .ensemble-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: var(--ens-space-4);
}
.ensemble-workspace .ensemble-record { border: 1px solid var(--ens-border); border-radius: var(--ens-radius-2); padding: var(--ens-space-4); background: var(--ens-surface); overflow-wrap: anywhere; }
.ensemble-workspace .ensemble-selection { outline: 2px solid var(--ens-accent); outline-offset: -2px; }
.ensemble-workspace .ensemble-safe-preview { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
.ensemble-workspace .ensemble-safe-li { margin: var(--ens-space-1) 0; padding-inline-start: 1em; }
.ensemble-workspace .ensemble-original-bytes { white-space: pre-wrap; overflow-wrap: anywhere; background: var(--ens-code-bg); border-radius: var(--ens-radius-1); padding: var(--ens-space-3); }

/* Bare-element defaults for markup that predates the primitives (kept deliberately
 * narrow so .ens-* classes always win). */
.ensemble-workspace button,
.ensemble-workspace input,
.ensemble-workspace select,
.ensemble-workspace textarea { font: inherit; }
.ensemble-workspace fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
.ensemble-workspace legend { color: var(--ens-text); }
.ensemble-workspace pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-width: 100%;
  background: var(--ens-code-bg);
  padding: var(--ens-space-4);
  border-radius: var(--ens-radius-1);
  font: var(--ens-type-mono);
  margin: var(--ens-space-3) 0;
}
.ensemble-workspace code { font-family: var(--ens-font-mono); font-size: 12px; }
.ensemble-workspace a { color: var(--ens-info-ink); }
.ensemble-workspace hr { border: none; border-top: 1px solid var(--ens-border); }
.ensemble-workspace img { max-width: 100%; }

/* ============================================================
   Page views (pages/work | materials | learning | audit)
   ------------------------------------------------------------
   Geometry the four page bodies need and the component classes above do not
   express: the 300px master column with its own scroller (so the table header can
   stick), the fluid inspector, the 36px ledger row and the timeline ledger. These
   live HERE, in the one token vocabulary, rather than in a second stylesheet —
   a page-specific class that no stylesheet defines is exactly how the previous
   render layer rotted. Every rule is expressed in --ens-* tokens, so light/dark
   follow automatically and a token change moves the pages with it.
   ============================================================ */

/* ---- the two body cells: each owns its scroller ---- */
.ensemble-workspace .ens-page-master {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  position: relative;
  overflow: hidden;
  background: var(--ens-surface);
  border-inline-end: 1px solid var(--ens-border);
  /* A size container: the table's columns answer to the CELL width, not the viewport. */
  container-type: inline-size;
}
.ensemble-workspace .ens-page-scroll { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; }
.ensemble-workspace .ens-page-inspector { min-width: 0; min-height: 0; overflow: auto; background: var(--ens-bg); }

/* ---- master header / footer: quiet ledger bands, not app chrome ---- */
.ensemble-workspace .ens-page-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--ens-space-3);
  min-height: 34px;
  padding: var(--ens-space-2) var(--ens-space-4);
  border-bottom: 1px solid var(--ens-border);
  font: var(--ens-type-label);
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-page-head-gap { margin-inline-start: auto; }
.ensemble-workspace .ens-page-foot {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--ens-space-3);
  justify-content: space-between;
  min-height: 30px;
  padding: var(--ens-space-2) var(--ens-space-4);
  border-top: 1px solid var(--ens-border);
  font: var(--ens-type-label);
  color: var(--ens-text-2);
}

/* ---- inspector body: one vertical rhythm for every segment ---- */
.ensemble-workspace .ens-page-pad {
  display: grid;
  gap: var(--ens-space-4);
  align-content: start;
  padding: var(--ens-space-4) var(--ens-space-5) var(--ens-space-6);
}
.ensemble-workspace .ens-page-stack { display: grid; gap: var(--ens-space-3); }
.ensemble-workspace .ens-page-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--ens-space-3); }
.ensemble-workspace .ens-page-title { font: var(--ens-type-page); margin: 0; overflow-wrap: anywhere; }
.ensemble-workspace .ens-page-section {
  font: var(--ens-type-section);
  margin: 0;
  display: flex;
  align-items: baseline;
  gap: var(--ens-space-3);
  flex-wrap: wrap;
}
.ensemble-workspace .ens-page-label {
  font: var(--ens-type-label);
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-page-note { font: var(--ens-type-label); font-weight: 400; color: var(--ens-text-2); }
.ensemble-workspace .ens-page-prose { font: var(--ens-type-cell); color: var(--ens-text); margin: 0; overflow-wrap: anywhere; }
.ensemble-workspace .ens-page-muted { font: var(--ens-type-cell); color: var(--ens-text-2); margin: 0; }
/* 11px mono is label-sized text, so it takes the secondary ink: tertiary measures 3.0:1
   on the surface fill, which fails AA at this size (found by pages-harness/measure.mjs). */
.ensemble-workspace .ens-page-mono { font-family: var(--ens-font-mono); font-size: 11px; color: var(--ens-text-2); white-space: nowrap; }
.ensemble-workspace .ens-page-mono--wrap { white-space: normal; overflow-wrap: anywhere; }

/* ---- ledger rows in a master cell: two-line title, meta column right-aligned ----
   The density rules target the master's own table rather than a modifier class: the Table
   primitive takes no className, so an "ens-page-table" selector would be a class that no
   markup ever carries. */
.ensemble-workspace .ens-page-master .ens-table tbody td { padding-block: 5px; vertical-align: top; }
.ensemble-workspace .ens-page-master .ens-table thead th { padding-block: var(--ens-space-2); }
.ensemble-workspace .ens-page-cells { display: grid; gap: 2px; min-height: 26px; align-content: center; }
.ensemble-workspace .ens-page-pick {
  display: block;
  width: 100%;
  min-height: 24px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ens-text);
  font: 500 12.5px/1.3 var(--ens-font-ui);
  text-align: start;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.ensemble-workspace .ens-page-pick:hover { text-decoration: underline; }
.ensemble-workspace .ens-page-excerpt {
  font: var(--ens-type-cell);
  color: var(--ens-text-2);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
/* The raw object id is the first thing to go in a narrow master: it is already stated in the
   inspector and in the pane header, and a middle-shortened id wraps into two fragments.
   The CELL width decides, not the viewport — the master is a size container. */
@container (max-width: 400px) {
  .ensemble-workspace .ens-page-col-id { display: none; }
}

/* ---- timeline ledger: one invocation's evidence, in recorded order ---- */
.ensemble-workspace .ens-page-timeline {
  display: grid;
  border: 1px solid var(--ens-border);
  border-radius: var(--ens-radius-2);
  overflow: hidden;
  background: var(--ens-surface);
}
.ensemble-workspace .ens-page-ev {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr);
  gap: var(--ens-space-3);
  padding: var(--ens-space-3) var(--ens-space-4);
  border-bottom: 1px solid var(--ens-border);
}
.ensemble-workspace .ens-page-ev:last-child { border-bottom: 0; }
.ensemble-workspace .ens-page-ev--attempt { background: var(--ens-raised); }
.ensemble-workspace .ens-page-kind {
  justify-self: start;
  align-self: start;
  padding: 1px 4px;
  border: 1px solid var(--ens-border);
  border-radius: 3px;
  background: var(--ens-overlay);
  font-family: var(--ens-font-mono);
  font-size: 10px;
  font-weight: 600;
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-page-ev-title { font: 500 12.5px/1.35 var(--ens-font-ui); overflow-wrap: anywhere; }
.ensemble-workspace .ens-page-ev-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ens-space-3);
  margin-top: 2px;
  font: var(--ens-type-label);
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-page-ev-note {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ens-space-3);
  align-items: baseline;
  margin-top: 3px;
  font: var(--ens-type-cell);
  color: var(--ens-text-2);
  overflow-wrap: anywhere;
}

/* ---- decision strip: the verdict controls, separated by a dashed rule ---- */
.ensemble-workspace .ens-page-decision {
  display: grid;
  gap: var(--ens-space-3);
  padding: var(--ens-space-3) var(--ens-space-4);
  border-top: 1px dashed var(--ens-border);
  background: var(--ens-raised);
}
.ensemble-workspace .ens-page-decision-actions { display: flex; flex-wrap: wrap; gap: var(--ens-space-3); align-items: center; }
.ensemble-workspace .ens-page-decision-actions .ens-page-label { margin-inline-end: auto; }

/* ---- scope/object picker band above a master list ---- */
.ensemble-workspace .ens-page-picker {
  display: grid;
  gap: var(--ens-space-2);
  padding: var(--ens-space-3) var(--ens-space-4);
  border-bottom: 1px solid var(--ens-border);
  background: var(--ens-surface);
}
.ensemble-workspace .ens-page-picker .ens-select,
.ensemble-workspace .ens-page-picker .ens-input { min-height: 32px; }

/* ---- inert preview: text only, its own scroller, never a remote load ---- */
.ensemble-workspace .ens-page-preview {
  border: 1px solid var(--ens-border);
  border-radius: var(--ens-radius-2);
  background: var(--ens-surface);
  padding: var(--ens-space-3) var(--ens-space-4);
  max-height: 46vh;
  overflow: auto;
}
.ensemble-workspace .ens-page-preview .ensemble-safe-preview p { margin: 0 0 var(--ens-space-2); }
.ensemble-workspace .ens-page-preview .ensemble-safe-preview p:last-child { margin-bottom: 0; }
.ensemble-workspace .ens-page-preview h3 { font: var(--ens-type-section); margin: var(--ens-space-3) 0 var(--ens-space-2); }
.ensemble-workspace .ens-page-raw {
  margin: 0;
  max-height: 46vh;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--ens-code-bg);
  border-radius: var(--ens-radius-1);
  padding: var(--ens-space-3);
  font: var(--ens-type-mono);
}

/* 390px: one column; the inspector arrives as a sheet, so nothing may clip. */
@media (max-width: 819px) {
  .ensemble-workspace .ens-page-master { border-inline-end: 0; border-bottom: 1px solid var(--ens-border); }
  .ensemble-workspace .ens-page-pad { padding: var(--ens-space-3); }
  .ensemble-workspace .ens-page-preview,
  .ensemble-workspace .ens-page-raw { max-height: none; }
}

/* ============================================================
   Motion — reduced-motion contract from the spec §7:
   shimmer goes static, sheets fade, everything else is 0.01ms.
   ============================================================ */
@media (prefers-reduced-motion: reduce) {
  .ensemble-workspace *,
  .ensemble-workspace *::before,
  .ensemble-workspace *::after {
    transition-duration: 0.01ms;
    animation-duration: 0.01ms;
    animation-iteration-count: 1;
  }
  .ensemble-workspace .ens-skeleton__row {
    animation: none;
    opacity: .6;
  }
  .ensemble-workspace .ens-sheet { animation: none; }
}

/* ============================================================
   Owner surface — review split (form left, frozen review right, sticky).
   ============================================================ */
.ensemble-workspace .ens-review-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--ens-space-5);
  align-items: start;
}
.ensemble-workspace .ens-review-panel {
  position: sticky;
  top: var(--ens-space-3);
}

/* The review decision must sit beside the form at the primary width; below ~640px the
   two columns collapse to a stack (the sheet is already full-width at ≤480px). */
@media (max-width: 640px) {
  .ensemble-workspace .ens-review-split {
    grid-template-columns: minmax(0, 1fr);
  }
  .ensemble-workspace .ens-review-panel {
    position: static;
  }
}

/* ============================================================
   Environment preferences — the owner sheet's secondary ledger.

   Deliberately quieter than the project action form next to it: no card for the two
   read-only panels (they are statements, not actions), one bordered card per *write*
   panel, and the two revisions stated in mono so desired and applied can never be
   mistaken for the project's snapshot. Everything is expressed in --ens-* tokens.
   ============================================================ */
.ensemble-workspace .ens-env {
  display: grid;
  gap: var(--ens-space-3);
  padding-bottom: var(--ens-space-5);
  margin-bottom: var(--ens-space-5);
  border-bottom: 1px solid var(--ens-border);
  /* The section answers to the width it is given (the owner Sheet is ~520px), not to the
     viewport: a 390px pane and a 390px sheet are not the same amount of room. */
  container-type: inline-size;
}
.ensemble-workspace .ens-env-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--ens-space-3);
}
.ensemble-workspace .ens-env-head-gap { margin-inline-start: auto; }

/* The two read-only panels stack by default — that is the Sheet's real width — and sit side
   by side only when the section itself is wide enough to keep both revision lines unwrapped. */
.ensemble-workspace .ens-env-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--ens-space-4);
  align-items: start;
}
@container (min-width: 620px) {
  .ensemble-workspace .ens-env-split { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
}
.ensemble-workspace .ens-env-panel {
  display: grid;
  gap: var(--ens-space-2);
  min-width: 0;
  padding-inline-start: var(--ens-space-3);
  border-inline-start: 3px solid var(--ens-border);
}
/* The saved preferences are the section's actual content, so they are shown in full and the
   Sheet's own scroller moves — a clipped JSON block with no affordance reads as corruption.
   The *review* and *receipt* dumps (raw payloads an owner inspects, not reads) keep a cap. */
.ensemble-workspace .ens-env-panel .ens-env-pre { max-height: none; }
.ensemble-workspace .ens-env-panel--desired { border-inline-start-color: var(--ens-accent); }
.ensemble-workspace .ens-env-panel--applied { border-inline-start-color: var(--ens-ok); }
.ensemble-workspace .ens-env-panel-title {
  font: 600 12.5px/1.35 var(--ens-font-ui);
  margin: 0;
  color: var(--ens-text);
}
/* One revision line: an uppercase key plus a mono, copyable value. */
.ensemble-workspace .ens-env-rev {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--ens-space-2) var(--ens-space-3);
  margin: 0;
  min-width: 0;
}
.ensemble-workspace .ens-env-rev-key {
  font: var(--ens-type-label);
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--ens-text-2);
}
.ensemble-workspace .ens-env-pre {
  margin: 0;
  max-height: 240px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--ens-code-bg);
  border-radius: var(--ens-radius-1);
  padding: var(--ens-space-3);
  font: var(--ens-type-mono);
}
/* Recorded applications: one block each, its targets as ledger rows. */
.ensemble-workspace .ens-env-applications { display: grid; gap: var(--ens-space-3); }
.ensemble-workspace .ens-env-application {
  display: grid;
  gap: var(--ens-space-2);
  padding: var(--ens-space-2) 0;
  border-top: 1px dashed var(--ens-border);
}
.ensemble-workspace .ens-env-application:first-child { border-top: 0; padding-top: 0; }
.ensemble-workspace .ens-env-targets { display: grid; gap: var(--ens-space-1); }
.ensemble-workspace .ens-env-target {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--ens-space-2) var(--ens-space-3);
  min-height: 24px;
  padding-block: 2px;
}
.ensemble-workspace .ens-env-target-name {
  font: 500 12px/1.4 var(--ens-font-mono);
  color: var(--ens-text);
  overflow-wrap: anywhere;
}
.ensemble-workspace .ens-env-target-rev {
  font: var(--ens-type-label);
  color: var(--ens-text-2);
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--ens-space-1) var(--ens-space-2);
}
.ensemble-workspace .ens-env-target-rev code { font-size: 11px; color: var(--ens-text); }

/* The review's definition list carries a 40-hex revision, so its term column is tighter than
   the default; at 390px even that leaves too little room and the revision breaks mid-hex.
   Below 480px the pair stacks (term above value) so the value keeps one full line. */
.ensemble-workspace .ens-env-review .ens-dl,
.ensemble-workspace .ens-env-receipt .ens-dl { grid-template-columns: minmax(88px, 116px) minmax(0, 1fr); }
@media (max-width: 480px) {
  .ensemble-workspace .ens-env-review .ens-dl,
  .ensemble-workspace .ens-env-receipt .ens-dl { grid-template-columns: minmax(0, 1fr); gap: var(--ens-space-1) 0; }
  .ensemble-workspace .ens-env-review .ens-dl dt,
  .ensemble-workspace .ens-env-receipt .ens-dl dt { margin-top: var(--ens-space-2); }
  .ensemble-workspace .ens-env-review .ens-dl dt:first-of-type,
  .ensemble-workspace .ens-env-receipt .ens-dl dt:first-of-type { margin-top: 0; }
}

/* Write panels: the same card anatomy as the action form, one step quieter. */
.ensemble-workspace .ens-env-apply,
.ensemble-workspace .ens-env-review,
.ensemble-workspace .ens-env-receipt { display: grid; gap: var(--ens-space-3); }
.ensemble-workspace .ens-env-preview {
  display: grid;
  gap: var(--ens-space-2);
  margin-top: var(--ens-space-2);
  padding-top: var(--ens-space-3);
  border-top: 1px dashed var(--ens-border);
}
.ensemble-workspace .ens-env-save { display: grid; gap: var(--ens-space-3); }
.ensemble-workspace .ens-env-save .ens-textarea { min-height: 160px; }
.ensemble-workspace .ens-env-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--ens-space-3);
  min-height: 24px;
}

/* ============================================================
   Narrow panes — every control must survive 390px.
   ============================================================ */
@media (max-width: 480px) {
  .ensemble-workspace .ens-dl,
  .ensemble-workspace .ensemble-meta { grid-template-columns: minmax(72px, 96px) minmax(0, 1fr); }
  .ensemble-workspace .ens-sheet { width: 100%; border-radius: 0; }
  .ensemble-workspace .ens-table thead th,
  .ensemble-workspace .ens-table tbody td { padding-inline: var(--ens-space-2); }
  /* The owner Sheet is ~520px wide, so on a phone the preferences block gets its own
     shorter scroller instead of pushing the write panels below the fold. */
  .ensemble-workspace .ens-env-pre { max-height: 200px; }

`;
