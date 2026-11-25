/**
 * Per-kind record cards for user-facing reads.
 *
 * The previous `Value` renderer recursively dumped every wire field as a `dl`. For a person
 * reading an invocation/attempt/contribution/check/lesson/domain, that means a wall of
 * `object_id`/`invocation_id`/`authorization_epoch` noise instead of the prose they came
 * for. These cards show the human-readable fields first and move the opaque ids into a
 * "Details" disclosure, so "readable" and "precise" are both available without the ids
 * becoming the primary interface.
 *
 * This is a presentation module only: it never invents facts, never fabricates a title,
 * and never infers a relationship. Every rendered field comes straight from the record.
 */
import { type ReactNode } from "react";
import { text, type Fields } from "./protocol.ts";
import type { Translate } from "./locales.ts";

function idOf(item: Fields): string | undefined {
  return text(item.id) ?? text(item.object_id) ?? text(item.invocation_id);
}

function badge(value: string | undefined, fallback: string): ReactNode {
  return value !== undefined && value !== "" ? <span className="ensemble-badge">{value}</span> : <span className="ensemble-muted">{fallback}</span>;
}

/** A labelled metadata row, only when the value is present. */
export function Meta({ label, value }: { label: ReactNode; value: ReactNode }): ReactNode {
  if (value === undefined || value === null || value === "") return null;
  return <div className="ensemble-meta"><dt>{label}</dt><dd>{value}</dd></div>;
}

/** Coerce a wire JSON scalar to a renderable node; objects/arrays are not rendered by these cards. */
function scalar(value: unknown): ReactNode {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

/** Invocation: title/goal/deliverable first; ids in Details. */
function InvocationCard({ item, t }: { item: Fields; t: Translate }): ReactNode {
  const id = idOf(item);
  const goal = text(item.goal);
  const deliverable = text(item.deliverable);
  return <article className="ensemble-card"><h3>{text(item.title) ?? id ?? t("invocation")}</h3>
    {text(item.lifecycle) && badge(text(item.lifecycle), t("invocation"))}
    {goal && <p>{goal}</p>}
    {deliverable && <p>{deliverable}</p>}
    <dl><Meta label={t("status")} value={text(item.lifecycle)} /><Meta label={t("revision")} value={String(item.object_revision ?? "—")} /></dl>
    {id !== undefined && <details><summary>{t("detail")}</summary><dl><Meta label={t("identifier")} value={<code>{id}</code>} /></dl></details>}
  </article>;
}

/** Attempt: question + progress first. */
function AttemptCard({ item, t }: { item: Fields; t: Translate }): ReactNode {
  const id = idOf(item);
  const question = text(item.question) ?? text(item.expected_output);
  const difference = text(item.difference_or_redundancy);
  return <article className="ensemble-card"><h3>{question ?? id ?? t("attempts")}</h3>
    {text(item.progress) && badge(text(item.progress), t("attempts"))}
    {difference && <p>{difference}</p>}
    <dl><Meta label={t("status")} value={text(item.progress)} /><Meta label={t("revision")} value={String(item.object_revision ?? "—")} /></dl>
    {id !== undefined && <details><summary>{t("detail")}</summary><dl><Meta label={t("identifier")} value={<code>{id}</code>} /></dl></details>}
  </article>;
}

/** Contribution: summary + disposition. */
function ContributionCard({ item, t }: { item: Fields; t: Translate }): ReactNode {
  const id = idOf(item);
  const limitations = text(item.limitations);
  return <article className="ensemble-card"><h3>{text(item.summary) ?? id ?? t("contributions")}</h3>
    {text(item.disposition) && badge(text(item.disposition), t("disposition"))}
    {limitations && <p>{limitations}</p>}
    <dl><Meta label={t("returned")} value={text(item.state)} /><Meta label={t("disposition")} value={text(item.disposition)} /><Meta label={t("checkResult")} value={text(item.check_result)} /></dl>
    {id !== undefined && <details><summary>{t("detail")}</summary><dl><Meta label={t("identifier")} value={<code>{id}</code>} /></dl></details>}
  </article>;
}

/** Check: method + result. */
function CheckCard({ item, t }: { item: Fields; t: Translate }): ReactNode {
  const id = idOf(item);
  const limits = text(item.limits);
  return <article className="ensemble-card"><h3>{text(item.method) ?? text(item.action) ?? id ?? t("checks")}</h3>
    {text(item.result) && badge(text(item.result), t("checkResult"))}
    {limits && <p>{limits}</p>}
    <dl><Meta label={t("checkResult")} value={text(item.result)} /></dl>
    {id !== undefined && <details><summary>{t("detail")}</summary><dl><Meta label={t("identifier")} value={<code>{id}</code>} /></dl></details>}
  </article>;
}

/** Lesson: title/trigger/action/invalidation first. */
function LessonCard({ item, t }: { item: Fields; t: Translate }): ReactNode {
  const id = idOf(item);
  const trigger = text(item.trigger);
  const action = text(item.action);
  const invalidation = text(item.invalidation_condition);
  return <article className="ensemble-card"><h3>{text(item.title) ?? id ?? t("lessons")}</h3>
    {text(item.status) && badge(text(item.status), t("status"))}
    {trigger && <p>{trigger}</p>}
    {action && <p>{action}</p>}
    {invalidation && <p>{invalidation}</p>}
    {id !== undefined && <details><summary>{t("detail")}</summary><dl><Meta label={t("identifier")} value={<code>{id}</code>} /></dl></details>}
  </article>;
}

/** Domain: title/overview/audience. */
function DomainCard({ item, t }: { item: Fields; t: Translate }): ReactNode {
  const id = idOf(item);
  const overview = text(item.overview);
  const audience = text(item.audience);
  return <article className="ensemble-card"><h3>{text(item.title) ?? id ?? t("domains")}</h3>
    {overview && <p>{overview}</p>}
    {audience && <p>{audience}</p>}
    {id !== undefined && <details><summary>{t("detail")}</summary><dl><Meta label={t("identifier")} value={<code>{id}</code>} /></dl></details>}
  </article>;
}

/** Render one record by kind; a single View action is rendered by this module, never by the caller. */
export function RecordCard({ item, t, onView, fallback }: { item: Fields; t: Translate; onView?: (item: Fields) => void; fallback?: (item: Fields) => ReactNode }): ReactNode {
  const kind = text(item.kind) ?? (recordHasKind(item) ? undefined : "invocation");
  const view = onView === undefined ? null : <button type="button" onClick={() => onView(item)}>{t("view")}</button>;
  let card: ReactNode;
  switch (kind) {
    case "invocation": card = <InvocationCard item={item} t={t} />; break;
    case "attempt": card = <AttemptCard item={item} t={t} />; break;
    case "contribution": card = <ContributionCard item={item} t={t} />; break;
    case "check": card = <CheckCard item={item} t={t} />; break;
    case "lesson": card = <LessonCard item={item} t={t} />; break;
    case "domain": card = <DomainCard item={item} t={t} />; break;
    default: card = fallback === undefined ? <InvocationCard item={item} t={t} /> : fallback(item);
  }
  return <>{card}{view}</>;
}

function recordHasKind(item: Fields): boolean {
  return typeof (item as { kind?: unknown }).kind === "string";
}
