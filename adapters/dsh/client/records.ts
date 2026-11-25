/**
 * Record classification shared by the renderer and its tests.
 *
 * No React, DOM or `@deepseek-ai/*` import. The shape test exists because the history
 * field names were once misread (`revision`/`created_at`/`when` instead of
 * `committed_revision`/`operation_id`/`sequence`/`action`/`actor`/`changed`), which made
 * every history entry fall through to the invocation card and render as "Invocation / —".
 * Classification at a pure boundary catches that without a browser.
 */
import type { Fields } from "./protocol.ts";

/** A committed history entry: one revision of an object's ledger. */
export function isHistoryEntryShape(item: Fields): boolean {
  return item.committed_revision !== undefined || item.operation_id !== undefined || (item.changed !== undefined && item.action !== undefined);
}
