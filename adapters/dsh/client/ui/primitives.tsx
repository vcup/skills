/**
 * Ensemble primitives — a vendored, dependency-free React component kit.
 *
 * WHY VENDORED: `@deepseek-ai/dsh-client-ui-primitives` is NOT in the packed client's
 * module seed (implementer-brief.md §2.3) — importing it breaks the bundle. This file
 * imports React only; every visual decision comes from `./tokens.ts` (the `--ens-*` layer).
 *
 * Conventions (non-negotiable, enforced at the type level where possible):
 *  - Named exports only, no `React.FC`, no `any`, no default exports.
 *  - A11y is a requirement: keyboard operable, `:focus-visible` rings from the token
 *    layer, correct roles/names, 24px minimum targets (44px on coarse pointers via CSS).
 *  - Never colour-only status: every pill carries text AND a dot.
 *  - No emoji icons; inline SVG only.
 *  - Every component is usable at 390px (the token layer carries the <480px rules).
 */
import {
  type ChangeEventHandler,
  type ComponentPropsWithoutRef,
  type MouseEventHandler,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

/* ============================================================
   Shared tiny inline-SVG icon set (14px outline style; decorative
   usages are aria-hidden by their parents).
   ============================================================ */

const ICON_STROKE = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function SvgIcon({ path, size = 14, viewBox = "0 0 16 16" }: { path: string; size?: number; viewBox?: string }): ReactNode {
  return (
    <svg width={size} height={size} viewBox={viewBox} aria-hidden="true" focusable="false">
      <path d={path} {...ICON_STROKE} />
    </svg>
  );
}

/** Decorative glyphs used across primitives. Each is meaningful only next to text. */
export const Icons = {
  copy: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M5.5 5.5h7v7h-7zM3.5 10.5v-7h7" />
  ),
  check: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M3 8.5l3.5 3.5L13 4.5" />
  ),
  chevronRight: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M6 3.5L10.5 8L6 12.5" />
  ),
  close: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M4 4l8 8M12 4l-8 8" />
  ),
  info: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M8 7.5v4M8 4.8v.4M1.5 8a6.5 6.5 0 1013 0 6.5 6.5 0 00-13 0z" />
  ),
  warn: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M8 2.5L14.5 13.5h-13L8 2.5zM8 7v3.2M8 12.1v.3" />
  ),
  danger: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M1.5 8a6.5 6.5 0 1013 0 6.5 6.5 0 00-13 0zM5.5 5.5l5 5M10.5 5.5l-5 5" />
  ),
  success: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M1.5 8a6.5 6.5 0 1013 0 6.5 6.5 0 00-13 0zM5 8.2l2.2 2.2L11.5 6" />
  ),
  question: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M6.2 6.2A1.9 1.9 0 118 9.9v1M8 13.1v.2M1.5 8a6.5 6.5 0 1013 0 6.5 6.5 0 00-13 0z" />
  ),
  inbox: (p: { size?: number }): ReactNode => (
    <SvgIcon {...p} path="M2.5 8.5h3l1 2h3l1-2h3M2.5 8.5L4 3.5h8l1.5 5v4h-11v-4z" />
  ),
} as const;

/* ============================================================
   Button
   ============================================================ */

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends Omit<ComponentPropsWithoutRef<"button">, "ref"> {
  /** Visual weight. Default `secondary`. */
  readonly variant?: ButtonVariant;
  /** `sm` = 24px control (toolbars, banner footers), `md` = 32px. Default `md`. */
  readonly size?: ButtonSize;
  /** Shows a spinner and sets `aria-busy="true"`; the button stays clickable while busy. */
  readonly busy?: boolean;
  /** A disabled button MUST say why: sets `disabled`, `title`, and wires
   * `aria-describedby` to a visually-hidden reason element. */
  readonly disabledReason?: string;
}

/**
 * The one non-obvious decision: a disabled `<button>` is unfocusable, so its reason
 * would be unreachable for screen readers and keyboard users. We still render a real
 * `disabled` (no fake-enabled footguns) but ALSO expose the reason through
 * `title` + a persistent visually-hidden node referenced by `aria-describedby`,
 * which assistive tech announces on the nearest focusable context.
 */
export function Button({
  variant = "secondary",
  size = "md",
  busy = false,
  disabledReason,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps): ReactNode {
  const reasonId = useId();
  const isDisabled = disabled === true;
  const classes = ["ens-btn", `ens-btn--${variant}`, size === "sm" ? "ens-btn--sm" : "ens-btn--md", className]
    .filter((c) => typeof c === "string" && c !== "")
    .join(" ");
  return (
    <>
      <button
        {...rest}
        type={type}
        className={classes}
        disabled={isDisabled}
        aria-busy={busy || undefined}
        aria-describedby={isDisabled && disabledReason !== undefined ? reasonId : rest["aria-describedby"]}
        title={isDisabled && disabledReason !== undefined ? disabledReason : rest.title}
      >
        {busy ? (
          <svg className="ens-btn__spinner" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="28 10" strokeLinecap="round" />
          </svg>
        ) : null}
        {children}
      </button>
      {isDisabled && disabledReason !== undefined ? (
        <span id={reasonId} className="ens-vh">
          {disabledReason}
        </span>
      ) : null}
    </>
  );
}

/* ============================================================
   IconButton — the label is REQUIRED at the type level
   ============================================================ */

export interface IconButtonProps extends Omit<ComponentPropsWithoutRef<"button">, "ref" | "children" | "aria-label" | "title"> {
  /** Required: an icon-only button has no text content, so the accessible name
   * cannot be optional — this is enforced here, not by review. */
  readonly label: string;
  /** Overrides the tooltip if the visible convention differs from the name. */
  readonly title?: string;
  readonly children: ReactNode;
}

export function IconButton({ label, title, children, className, disabled, ...rest }: IconButtonProps): ReactNode {
  return (
    <button {...rest} type="button" className={["ens-icon-btn", className].filter(Boolean).join(" ")} disabled={disabled} aria-label={label} title={title ?? label}>
      {children}
    </button>
  );
}

/* ============================================================
   Field (label + required marker + help + error, wired)
   ============================================================ */

/** The aria wiring `Field` computes for its control; spread it onto the input. */
export interface FieldControlAria {
  readonly id: string;
  readonly "aria-describedby"?: string;
  readonly "aria-invalid"?: true;
}

export interface FieldProps {
  readonly label: ReactNode;
  readonly required?: boolean;
  /** Marker text for `required` (default "*" — announced by the label text itself). */
  readonly requiredMarker?: string;
  readonly help?: ReactNode;
  /** When set, the error renders NEAR the field (below the control), the control gets
   * `aria-invalid` and the error id is appended to `aria-describedby`. */
  readonly error?: ReactNode;
  /** Optional explicit id; one is generated when omitted. */
  readonly id?: string;
  /** The control, receiving the pre-wired aria props. Rendered OUTSIDE the `<label>`
   * (label-wrapping-buttons is an a11y defect: the whole control becomes one label). */
  readonly children: (aria: FieldControlAria) => ReactNode;
}

export function Field({ label, required = false, requiredMarker = "*", help, error, id, children }: FieldProps): ReactNode {
  const generatedId = useId();
  const helpId = useId();
  const errorId = useId();
  const controlId = id ?? generatedId;
  const describedBy = [error !== undefined ? errorId : undefined, help !== undefined ? helpId : undefined]
    .filter(Boolean)
    .join(" ") || undefined;
  return (
    <div className="ens-field">
      <label className="ens-field__label" htmlFor={controlId}>
        {label}
        {required ? (
          <span className="ens-field__required" aria-hidden="true">
            {requiredMarker}
          </span>
        ) : null}
        {required ? <span className="ens-vh">(required)</span> : null}
      </label>
      {children({ id: controlId, "aria-describedby": describedBy, ...(error !== undefined ? { "aria-invalid": true as const } : {}) })}
      {error !== undefined ? (
        <span className="ens-field__error" id={errorId}>
          <Icons.warn size={12} />
          {error}
        </span>
      ) : null}
      {help !== undefined ? (
        <span className="ens-field__help" id={helpId}>
          {help}
        </span>
      ) : null}
    </div>
  );
}

/* ============================================================
   Input / Textarea / Select — plain styled natives
   ============================================================ */

export function Input({ className, ...rest }: Omit<ComponentPropsWithoutRef<"input">, "ref">): ReactNode {
  return <input {...rest} className={["ens-input", className].filter(Boolean).join(" ")} />;
}

export function Textarea({ className, ...rest }: Omit<ComponentPropsWithoutRef<"textarea">, "ref">): ReactNode {
  return <textarea {...rest} className={["ens-textarea", className].filter(Boolean).join(" ")} />;
}

export function Select({ className, children, ...rest }: Omit<ComponentPropsWithoutRef<"select">, "ref">): ReactNode {
  return (
    <select {...rest} className={["ens-select", className].filter(Boolean).join(" ")}>
      {children}
    </select>
  );
}

/* ============================================================
   CheckboxGroup — real <fieldset>/<legend>, distinct name
   ============================================================ */

export interface CheckboxOption {
  readonly value: string;
  readonly label: ReactNode;
  readonly disabled?: boolean;
}

export interface CheckboxGroupProps {
  /** A DISTINCT wire name per group: two rights groups (`grant` vs `delegable`) must
   * never collide into one payload — the original mis-grant defect (direction-c.md §10.4). */
  readonly name: string;
  readonly legend: ReactNode;
  /** The disambiguating caption under the legend (mandatory when two groups look alike). */
  readonly caption?: ReactNode;
  readonly options: readonly CheckboxOption[];
  /** Controlled value; omit for uncontrolled use with `defaultValue`. */
  readonly value?: readonly string[];
  readonly defaultValue?: readonly string[];
  readonly onChange?: (values: string[]) => void;
  /** `grant` gets an accent rule, `delegable` an idle one — same legend/caption anatomy. */
  readonly variant?: "grant" | "delegable";
}

export function CheckboxGroup({ name, legend, caption, options, value, defaultValue, onChange, variant = "grant" }: CheckboxGroupProps): ReactNode {
  const controlled = value !== undefined;
  const isChecked = (v: string): boolean => (controlled ? value.includes(v) : (defaultValue ?? []).includes(v));
  const handleChange: ChangeEventHandler<HTMLInputElement> = (event) => {
    if (!controlled || onChange === undefined) return;
    const next = event.target.checked ? [...value, event.target.value] : value.filter((v) => v !== event.target.value);
    onChange(next);
  };
  return (
    <fieldset className={["ens-cbg", variant === "delegable" ? "ens-cbg--delegable" : undefined].filter(Boolean).join(" ")} name={name}>
      <legend className="ens-cbg__legend">{legend}</legend>
      {caption !== undefined ? <p className="ens-cbg__caption">{caption}</p> : null}
      <div className="ens-cbg__grid">
        {options.map((option) => (
          <label key={option.value} className={option.disabled === true ? "ens-cbg__opt ens-cbg__opt--disabled" : "ens-cbg__opt"}>
            <input
              type="checkbox"
              name={name}
              value={option.value}
              checked={controlled ? isChecked(option.value) : undefined}
              defaultChecked={controlled ? undefined : isChecked(option.value)}
              disabled={option.disabled}
              onChange={handleChange}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/* ============================================================
   SegmentedControl — a radiogroup, deliberately NOT a tablist
   ============================================================ */

export interface SegmentedOption {
  readonly id: string;
  readonly label: ReactNode;
  readonly disabled?: boolean;
}

export interface SegmentedControlProps {
  /** Accessible name of the whole control (the visual strip has no text of its own). */
  readonly label: string;
  /** Distinct radio group name; one control = one group. */
  readonly name: string;
  readonly items: readonly SegmentedOption[];
  readonly value: string;
  readonly onChange: (id: string) => void;
}

/**
 * WHY RADIOGROUP, NOT TABLIST: this control is a *value selector* (the list-scope
 * switch Work|Materials|Learning|Audit swaps content of one master list; it does not
 * own tabpanels, so `role="tab"`'s contract — aria-controls/arrow-tab-order/automatic
 * activation — would be a lie to assistive tech). A radiogroup with native radio
 * inputs gives: exactly-one-value semantics, roving arrow-key navigation FOR FREE
 * (the browser implements it; no custom key handling to get wrong), and a name/role
 * that matches what the control does.
 */
export function SegmentedControl({ label, name, items, value, onChange }: SegmentedControlProps): ReactNode {
  const handleChange: ChangeEventHandler<HTMLInputElement> = (event) => {
    onChange(event.target.value);
  };
  return (
    <div className="ens-seg" role="radiogroup" aria-label={label}>
      {items.map((item) => {
        const inputId = `${name}-${item.id}`;
        return (
          <span key={item.id}>
            <input
              className="ens-seg__input"
              type="radio"
              id={inputId}
              name={name}
              value={item.id}
              checked={value === item.id}
              onChange={handleChange}
              disabled={item.disabled}
            />
            <label className="ens-seg__label" htmlFor={inputId}>
              {item.label}
            </label>
          </span>
        );
      })}
    </div>
  );
}

/* ============================================================
   Badge / StatusPill — text + dot, never colour alone
   ============================================================ */

export type PillTone = "ok" | "warn" | "danger" | "info" | "idle" | "neutral";

export interface StatusPillProps {
  readonly tone?: PillTone;
  /** `plain` drops the tint fill (used for passive row states, direction-c.md §5.6). */
  readonly plain?: boolean;
  /** REQUIRED text — the pill must be readable without colour. */
  readonly children: ReactNode;
}

export function StatusPill({ tone = "neutral", plain = false, children }: StatusPillProps): ReactNode {
  return (
    <span className={plain ? "ens-pill ens-pill--plain" : "ens-pill"} data-tone={tone}>
      <span className="ens-pill__dot" aria-hidden="true" />
      {children}
    </span>
  );
}

/** Alias for the same component: `Badge` reads better for counts/tags. */
export function Badge({ tone = "neutral", plain = false, children }: StatusPillProps): ReactNode {
  return <StatusPill tone={tone} plain={plain}>{children}</StatusPill>;
}

/* ============================================================
   Banner — severity variants, one role policy, ONE action
   ============================================================ */

export type BannerSeverity = "info" | "success" | "warn" | "danger" | "unknown";

export interface BannerProps {
  readonly severity: BannerSeverity;
  /** The state's NAME (e.g. "Archive unreachable"). */
  readonly title: ReactNode;
  /** The ONE sentence. */
  readonly children?: ReactNode;
  /** EXACTLY one recovery action — a competing second CTA is a spec violation. */
  readonly action?: ReactNode;
}

/**
 * ROLE POLICY: severities that signal a condition interrupting or blocking work
 * (`warn`, `danger`, `unknown`) render `role="alert"` — they are worth an interrupt.
 * Informational results (`info`, `success`) render `role="status"` — polite, announced
 * when idle. One policy, no per-call-site guessing.
 */
const ALERT_SEVERITIES: ReadonlySet<BannerSeverity> = new Set(["warn", "danger", "unknown"]);

const BANNER_GLYPH: Record<BannerSeverity, (p: { size?: number }) => ReactNode> = {
  info: Icons.info,
  success: Icons.success,
  warn: Icons.warn,
  danger: Icons.danger,
  unknown: Icons.question,
};

export function Banner({ severity, title, children, action }: BannerProps): ReactNode {
  return (
    <div className="ens-banner" data-severity={severity} role={ALERT_SEVERITIES.has(severity) ? "alert" : "status"}>
      <span className="ens-banner__glyph" aria-hidden="true">
        {BANNER_GLYPH[severity]({})}
      </span>
      <span className="ens-banner__title">{title}</span>
      {children !== undefined ? <span className="ens-banner__body">{children}</span> : null}
      {action !== undefined ? <span className="ens-banner__actions">{action}</span> : null}
    </div>
  );
}

/* ============================================================
   Table
   ============================================================ */

export interface TableColumn {
  readonly key: string;
  readonly header: ReactNode;
  /** Numeric/meta columns align `end` (right, tabular figures). */
  readonly align?: "start" | "end";
  readonly width?: string;
}

export interface TableRowData {
  readonly id: string;
  /** Column key → cell content. */
  readonly cells: Readonly<Record<string, ReactNode>>;
  /** Extra `data-*` row hooks (values are strings; keys go out as `data-<key>`). */
  readonly data?: Readonly<Record<string, string>>;
  readonly selected?: boolean;
}

export interface TableProps {
  readonly columns: readonly TableColumn[];
  readonly rows: readonly TableRowData[];
  /** Preferred: a real `<caption>`. Falls back to `aria-label` on the table. */
  readonly caption?: string;
  readonly ariaLabel?: string;
  /** Rendered when `rows` is empty (inside the table's tbody, as a full-width row). */
  readonly empty?: ReactNode;
}

export function Table({ columns, rows, caption, ariaLabel, empty }: TableProps): ReactNode {
  return (
    <div className="table-wrap">
      <table className="ens-table" aria-label={caption === undefined ? ariaLabel : undefined}>
        {caption !== undefined ? <caption>{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" data-align={column.align} style={column.width !== undefined ? { width: column.width } : undefined}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && empty !== undefined ? (
            <tr>
              <td colSpan={columns.length}>{empty}</td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id} data-row-id={row.id} aria-selected={row.selected} {...(row.data ?? {})}>
                {columns.map((column) => (
                  <td key={column.key} data-align={column.align}>
                    {row.cells[column.key]}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ============================================================
   DefinitionList — a real <dl>, grid rows, no display:contents
   ============================================================ */

export interface DefinitionItem {
  readonly term: ReactNode;
  readonly description: ReactNode;
}

export function DefinitionList({ items }: { readonly items: readonly DefinitionItem[] }): ReactNode {
  return (
    <dl className="ens-dl">
      {items.map((item, index) => (
        /* A real dl: dt/dd pairs as direct children — the old display:contents hack
         * destroyed the term/description grouping for assistive tech. */
        <DefinitionRow key={index} term={item.term} description={item.description} />
      ))}
    </dl>
  );
}

function DefinitionRow({ term, description }: DefinitionItem): ReactNode {
  return (
    <>
      <dt>{term}</dt>
      <dd>{description}</dd>
    </>
  );
}

/* ============================================================
   Disclosure — native <details>/<summary>, keyboard for free
   ============================================================ */

export function Disclosure({ summary, children, defaultOpen = false }: { readonly summary: ReactNode; readonly children: ReactNode; readonly defaultOpen?: boolean }): ReactNode {
  return (
    <details className="ens-disclosure" open={defaultOpen || undefined}>
      <summary className="ens-disclosure__summary">
        <span className="ens-disclosure__chevron" aria-hidden="true">
          <Icons.chevronRight />
        </span>
        {summary}
      </summary>
      <div className="ens-disclosure__body">{children}</div>
    </details>
  );
}

/* ============================================================
   Sheet — side panel, portal-free, focus-trapped
   ============================================================ */

export interface SheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Becomes the dialog's accessible name AND the visible heading. */
  readonly title: string;
  readonly closeLabel?: string;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Rendered IN PLACE (no portal): the caller must wrap `<Sheet/>` in a POSITIONED
 * container (the pane, or a sized overlay div) — `.ens-sheet-root` fills it with
 * `position:absolute; inset:0`, the backdrop dims it, and the panel anchors to its
 * inline-end edge. Focus is trapped with a keydown handler; Esc closes; focus returns
 * to the trigger — captured as `document.activeElement` the moment `open` flips true.
 */
export function Sheet({ open, onClose, title, closeLabel = "Close", children, footer }: SheetProps): ReactNode {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel)?.focus();
    return () => {
      restoreRef.current?.focus();
      restoreRef.current = null;
    };
  }, [open]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (panel === null) return;
      const focusables = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || active === panel)) {
        event.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );

  if (!open) return null;
  return (
    <div className="ens-sheet-root">
      <div className="ens-sheet-backdrop" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        className="ens-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <div className="ens-sheet__head">
          <h2 className="ens-sheet__title">{title}</h2>
          <IconButton label={closeLabel} onClick={onClose}>
            <Icons.close />
          </IconButton>
        </div>
        <div className="ens-sheet__body">{children}</div>
        {footer !== undefined ? <div className="ens-sheet__foot">{footer}</div> : null}
      </div>
    </div>
  );
}

/* ============================================================
   EmptyState
   ============================================================ */

export function EmptyState({ icon, title, children, action }: { readonly icon?: ReactNode; readonly title: ReactNode; readonly children?: ReactNode; readonly action?: ReactNode }): ReactNode {
  return (
    <div className="ens-empty">
      {icon !== undefined ? (
        <span className="ens-empty__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <p className="ens-empty__title">{title}</p>
      {children !== undefined ? <p className="ens-empty__body">{children}</p> : null}
      {action !== undefined ? <span>{action}</span> : null}
    </div>
  );
}

/* ============================================================
   Skeleton — aria-busy on the CONTAINER, never on the bars
   ============================================================ */

export function Skeleton({ rows = 3, label }: { readonly rows?: number; readonly label?: string }): ReactNode {
  return (
    <div className="ens-skeleton" aria-busy="true">
      {label !== undefined ? <span className="ens-vh">{label}</span> : null}
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="ens-skeleton__row" aria-hidden="true" />
      ))}
    </div>
  );
}

/* ============================================================
   Toolbar — layout only, no toolbar role
   ============================================================ */

/**
 * Deliberately NOT `role="toolbar"`: that role's ARIA contract requires roving
 * arrow-key focus management among its controls, which plain button children don't
 * implement. A labelled container keeps Tab order natural and honest.
 */
export function Toolbar({ label, children, className }: { readonly label?: string; readonly children: ReactNode; readonly className?: string }): ReactNode {
  return (
    <div className={["ens-toolbar", className].filter(Boolean).join(" ")} {...(label !== undefined ? { "aria-label": label } : {})}>
      {children}
    </div>
  );
}

/* ============================================================
   Mono — ids/revisions chip with copy-on-click
   ============================================================ */

export interface MonoProps {
  /** The full value (a 40-hex revision, an operation id). Never truncated in the copy. */
  readonly value: string;
  /** Localised accessible name / tooltip; defaults to "Copy". */
  readonly label?: string;
  /** Localised flash text after copying; defaults to "Copied". */
  readonly copiedLabel?: string;
  /** Wrap long values instead of ellipsising (bootstrap receipts, JSON digests). */
  readonly wrap?: boolean;
  readonly onClick?: MouseEventHandler<HTMLButtonElement>;
}

export function Mono({ value, label = "Copy", copiedLabel = "Copied", wrap = false, onClick }: MonoProps): ReactNode {
  const [copied, setCopied] = useState(false);
  const handleClick: MouseEventHandler<HTMLButtonElement> = (event) => {
    const finish = (): void => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    };
    if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      navigator.clipboard.writeText(value).then(finish, () => {});
    } else {
      finish();
    }
    onClick?.(event);
  };
  return (
    <button type="button" className={wrap ? "ens-mono ens-mono--wrap" : "ens-mono"} onClick={handleClick} title={copied ? copiedLabel : label} aria-label={`${label}: ${value}`}>
      <span aria-hidden="true">{copied ? <Icons.check size={12} /> : <Icons.copy size={12} />}</span>
      <span>{value}</span>
    </button>
  );
}
