/**
 * Ensemble token vocabulary — the `--ens-*` PLUGIN layer derived from the host
 * `--dsw-*` vocabulary, plus the pane-root base rules, keyboard-focus rules and the
 * two utilities every component shares.
 *
 * WHY ONE STRING / ONE `<style>`: there is deliberately no `import "./x.css"` — a CSS
 * import makes Bun emit a second build output and the packer hard-fails on
 * `outputs.length !== 1` (implementer-brief.md §2.1, scripts/pack-dsh.ts:403). The
 * component rules live in ./component-css.ts and are CONCATENATED here, so the shell
 * keeps injecting exactly one `ENSEMBLE_CSS` string as one `<style>` tag. The two
 * stylesheets a panel may install are this file and panel/style.ts — no third module.
 *
 * Two token layers, strictly separated:
 *   1. HOST vocabulary — `--dsw-alias-*`, `--dsw-radius-*`, `--dsw-focus-*`,
 *      `var(--dsw-font-family)`, `var(--ds-font-family-code)` (all verified to exist in
 *      packages/client/ui-theme/src/styles/*.css; implementer-brief.md §2.3).
 *   2. PLUGIN layer — every `--ens-*` here is DERIVED from a host var (or a color-mix
 *      of one) with a literal fallback so the sheet also renders standalone. Zero raw
 *      hex outside fallbacks.
 *
 * Hard rules honoured here: dark mode is keyed off `body[data-ds-dark-theme]` ONLY
 * (never `prefers-color-scheme`); no `--dsr-*` (it does not exist anywhere in the host);
 * no `@import`, no remote `url()`, no web fonts; everything scoped under
 * `.ensemble-workspace` so nothing leaks into the host page.
 */
export const ENSEMBLE_TOKENS_CSS = String.raw`
/* ============================================================
   Ensemble — token layer (light values; dark overrides below)
   ============================================================ */
.ensemble-workspace {
  /* --- color: surfaces ------------------------------------ */
  --ens-bg: var(--dsw-alias-bg-base, #FFFFFF);
  --ens-surface: var(--dsw-alias-bg-layer-1, #FAFBFC);
  --ens-raised: var(--dsw-alias-card-fill, #F4F6F8);
  --ens-overlay: var(--dsw-alias-bg-overlay, #FFFFFF);
  /* --- color: ink ------------------------------------------ */
  --ens-text: var(--dsw-alias-label-primary, #111418);
  --ens-text-2: var(--dsw-alias-label-secondary, #5A6472);
  /* Tertiary ink, re-derived after the adversarial probe: the raw tertiary var fails AA
   * (fallback #8A93A0 = 3.11:1 on white; the host's own bluish-600 = 3.71:1). 72%
   * toward black passes 4.5:1 on every surface it is used on — bg, surface AND the
   * light overlay that input placeholders sit on — for both the fallback and the real
   * host value. Fallback (99,106,115): 5.44 white / 5.26 surface / 4.58 overlay.
   * The cost is honest and noted: light text-3 is now within ~8 RGB units of text-2,
   * so the tertiary hierarchy reads faint in light mode; the AA constraint wins. */
  --ens-text-3: color-mix(in srgb, var(--dsw-alias-label-tertiary, #8A93A0) 72%, black);
  /* Ink used for SMALL text sitting on a tinted or plain surface. Kept separate from
   * the vivid --ens-ok/warn/danger (used for dots, rules and large/bold text) because
   * 4.5:1 at 11–13px is the binding constraint. The host's state hues are BRIGHT
   * (green-500/amber-500/red-600 measure 2.1–4.3:1 as small text), so the inks are
   * derived by color-mix toward black in light / white in dark — still host-derived,
   * never raw hex. Measured after fix: every ink ≥ 4.5:1 on its surfaces. */
  --ens-ok-ink: color-mix(in srgb, var(--dsw-alias-state-success-primary, #0E8A45) 45%, black);
  --ens-warn-ink: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #9A6700) 45%, black);
  --ens-danger-ink: color-mix(in srgb, var(--dsw-alias-state-error-primary, #C23B37) 70%, black);
  --ens-info-ink: color-mix(in srgb, var(--dsw-alias-state-business-primary, #1B54C4) 72%, black);
  /* --- color: lines & accents ------------------------------ */
  --ens-border: var(--dsw-alias-border-l2, rgba(0,0,0,.12));
  --ens-border-strong: var(--dsw-alias-border-selected, #1B66F0);
  /* TRAP (found in the ds-preview dark render): --dsw-alias-brand-primary is a
   * near-black NEUTRAL in light (neutral-bluish-1000) and a near-WHITE in dark
   * (neutral-bluish-50), while --dsw-alias-label-on-color stays white in BOTH —
   * any filled control derived from that pair goes white-on-white in dark mode.
   * The host's real accent hue is --dsw-alias-state-business-primary (deepseek-500,
   * mode-invariant); on-accent ink must flip to a dark literal in dark mode. */
  --ens-accent: var(--dsw-alias-state-business-primary, #1B66F0);
  --ens-accent-text: var(--dsw-alias-label-on-color, #FFFFFF);
  /* Buttons fill with a DARKER accent: white ink on the raw business blue is 4.23:1
   * (fails at 12.5px); 72% toward black clears 6:1. Tab/selection ink for small
   * accent-coloured text on the plain background. */
  --ens-accent-fill: color-mix(in srgb, var(--ens-accent) 72%, black);
  --ens-accent-ink: color-mix(in srgb, var(--ens-accent) 72%, black);
  /* --- color: states --------------------------------------- */
  --ens-ok: var(--dsw-alias-state-success-primary, #0E8A45);
  --ens-warn: var(--dsw-alias-state-warn-primary, #9A6700);
  --ens-danger: var(--dsw-alias-state-error-primary, #C23B37);
  --ens-idle: var(--dsw-alias-state-idle-primary, #5A6472);
  --ens-ok-bg: rgba(14,138,69,.10);
  --ens-warn-bg: rgba(154,103,0,.10);
  --ens-danger-bg: rgba(194,59,55,.10);
  --ens-info-bg: rgba(27,102,240,.10);
  --ens-idle-bg: rgba(90,100,114,.10);
  /* --- color: misc ----------------------------------------- */
  --ens-code-bg: var(--dsw-alias-markdown-code-block, #F2F4F6);
  --ens-backdrop: rgba(17,20,24,.44);
  --ens-hover: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05));
  --ens-shadow-overlay: 0 8px 24px rgba(0,0,0,.16);
  --ens-shadow-sheet: 0 -4px 16px rgba(0,0,0,.12);
  /* --- type ------------------------------------------------ */
  --ens-font-ui: var(--dsw-font-family, -apple-system, "Segoe UI", system-ui, "Noto Sans", sans-serif);
  --ens-font-mono: var(--ds-font-family-code, ui-monospace, "SF Mono", Menlo, Consolas, "Noto Sans Mono", monospace);
  --ens-type-page: 600 15px/1.3 var(--ens-font-ui);
  --ens-type-section: 600 13px/1.35 var(--ens-font-ui);
  --ens-type-body: 400 13px/1.5 var(--ens-font-ui);
  --ens-type-cell: 400 12.5px/1.45 var(--ens-font-ui);
  --ens-type-label: 500 11px/1.3 var(--ens-font-ui);
  --ens-type-mono: 400 12px/1.4 var(--ens-font-mono);
  /* --- spacing (8-step scale, 4px base) -------------------- */
  --ens-space-1: 2px;
  --ens-space-2: 4px;
  --ens-space-3: 8px;
  --ens-space-4: 12px;
  --ens-space-5: 16px;
  --ens-space-6: 24px;
  --ens-space-7: 32px;
  --ens-space-8: 48px;
  /* --- radii (mapped to host, never invented) -------------- */
  --ens-radius-1: var(--dsw-radius-xs, 4px);        /* controls            */
  --ens-radius-2: calc(var(--dsw-radius-xs, 4px) + 2px); /* cards: spec's 6px, still host-derived */
  --ens-radius-3: 999px;                            /* pills               */
  --ens-radius-sheet: var(--dsw-radius-sm, 8px);    /* sheets              */
  /* --- rows: ledger/list rows 36px, table+toolbar rows 40px */
  --ens-row-h: 36px;
  --ens-row-tall: 40px;
  /* --- motion ---------------------------------------------- */
  --ens-t-fast: 120ms;
  --ens-t-move: 180ms;
  --ens-t-panel: 240ms;
  --ens-ease: cubic-bezier(.2,0,.2,1);

  /* The pane is a guest: its own background is the host base and nothing else
   * (direction-c-tab.md §6 --ens-frame), so the tab is indistinguishable from DSH chrome. */
  --ens-frame: var(--dsw-alias-bg-base, #FFFFFF);

  /* Box model: contain every descendant; min-width:0 keeps flex/grid children
   * shrinkable at 390px instead of blowing out the pane. */
  box-sizing: border-box;
  min-width: 0;
  color: var(--ens-text);
  background-color: var(--ens-frame);
  font: var(--ens-type-body);
  -webkit-font-smoothing: antialiased;
}
.ensemble-workspace *,
.ensemble-workspace *::before,
.ensemble-workspace *::after {
  box-sizing: border-box;
  min-width: 0;
}

/* Dark theme. The host signals it with an attribute on <body>; the plugin mirrors the
 * same selector and re-declares ONLY the plugin layer — the host aliases resolve
 * themselves. */
body[data-ds-dark-theme] .ensemble-workspace {
  --ens-bg: var(--dsw-alias-bg-base, #0A0E14);
  --ens-surface: var(--dsw-alias-bg-layer-1, #12161D);
  --ens-raised: var(--dsw-alias-card-fill, #1A1F27);
  /* TRAP (found in the ds-preview dark measurement): the host's dark bg-overlay is a
   * MID-GRAY (neutral-bluish-700, rgb(97,102,107)) — secondary ink on it is only
   * 3.85:1. Sheets, inputs and secondary buttons therefore sit on bg-layer-1 in dark
   * mode, which keeps them a real dark surface (rgb(35,35,36)) and passes AA. */
  --ens-overlay: var(--dsw-alias-bg-layer-1, #1E242D);
  --ens-text: var(--dsw-alias-label-primary, #E8EBEF);
  --ens-text-2: var(--dsw-alias-label-secondary, #9BA5B2);
  /* Tertiary ink, re-derived after the adversarial probe: the fallback #6B7684 measured
   * 4.19:1 on bg and 3.38:1 on the old overlay. 80% toward white passes 4.5:1 on bg,
   * surface and overlay for both the fallback ((137,145,157): 6.08 / 5.83 / 4.90) and
   * the real host value (bluish-400 → (189,193,198)), while staying visibly dimmer
   * than text-2 in dark mode. */
  --ens-text-3: color-mix(in srgb, var(--dsw-alias-label-tertiary, #6B7684) 80%, white);
  --ens-ok-ink: color-mix(in srgb, var(--dsw-alias-state-success-primary, #4CC38A) 85%, white);
  --ens-warn-ink: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #E2B45C) 85%, white);
  --ens-danger-ink: color-mix(in srgb, var(--dsw-alias-state-error-primary, #F0716A) 70%, white);
  --ens-info-ink: color-mix(in srgb, var(--dsw-alias-state-business-primary, #7CACF8) 65%, white);
  --ens-border: var(--dsw-alias-border-l2, rgba(255,255,255,.14));
  --ens-border-strong: var(--dsw-alias-border-selected, #4E8DF5);
  --ens-accent: var(--dsw-alias-state-business-primary, #4E8DF5);
  /* In dark mode the host's business accent is a LIGHTER blue (deepseek-450), so the
   * fill keeps the raw accent and the on-accent ink flips to a dark literal — the
   * spec §4.1 pairing. (White ink on the dark-mode accent is only ~2.4:1.) */
  --ens-accent-text: #0B1220;
  --ens-accent-fill: var(--ens-accent);
  --ens-accent-ink: color-mix(in srgb, var(--ens-accent) 62%, white);
  --ens-ok: var(--dsw-alias-state-success-primary, #2FB46B);
  --ens-warn: var(--dsw-alias-state-warn-primary, #D9A53F);
  --ens-danger: var(--dsw-alias-state-error-primary, #E5534B);
  --ens-idle: var(--dsw-alias-state-idle-primary, #9BA5B2);
  --ens-ok-bg: rgba(47,180,107,.16);
  --ens-warn-bg: rgba(217,165,63,.14);
  --ens-danger-bg: rgba(229,83,75,.16);
  --ens-info-bg: rgba(78,141,245,.16);
  --ens-idle-bg: rgba(155,165,178,.14);
  --ens-code-bg: var(--dsw-alias-markdown-code-block, #222833);
  --ens-backdrop: rgba(0,0,0,.6);
  --ens-hover: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.07));
  --ens-shadow-overlay: 0 8px 24px rgba(0,0,0,.5);
  --ens-shadow-sheet: 0 -4px 16px rgba(0,0,0,.45);

  /* TRAP (direction-c.md §13.3 R1→R2, reproduced verbatim so nobody "simplifies" it away):
   * a custom property re-declared on an ANCESTOR does not re-resolve a color some
   * descendant already inherited as a computed value — inheritance passes the *computed*
   * color down, not the var() reference. If any dark region ever renders inside a light
   * scope (a demo band, a themed card), that region must re-declare its own
   * color + background-color from the --ens-* vars ON THE REGION ELEMENT, exactly as
   * this block re-declares them on the root. Declaring only the variables is the bug. */
  color: var(--ens-text);
  background-color: var(--ens-frame);
}

/* ============================================================
   Focus — keyboard-only rings, host-standard geometry
   ============================================================ */
.ensemble-workspace :focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4E8DF5));
  outline-offset: 2px;
  border-radius: var(--ens-radius-1);
}

/* ============================================================
   Utilities
   ============================================================ */
/* Visually hidden but read by assistive tech (never display:none, which removes it). */
.ensemble-workspace .ens-vh {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
/* Overflow containment for wide tables: the pane scrolls, the page never does. */
.ensemble-workspace .table-wrap {
  overflow: auto;
  max-width: 100%;
  overscroll-behavior-x: contain;
}
`;

/* The component stylesheet (buttons, forms, tables, banners, sheet, legacy aliases, motion
 * + narrow-pane rules) is concatenated below so the shell still ships ONE string. Its
 * content and the legacy-layer ownership note live in ./component-css.ts. */
import { ENSEMBLE_COMPONENT_CSS } from "./component-css.ts";

export const ENSEMBLE_CSS = ENSEMBLE_TOKENS_CSS + "\n" + ENSEMBLE_COMPONENT_CSS;
