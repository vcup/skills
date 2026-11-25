/**
 * Pure time formatting, shared by the renderer and its tests.
 *
 * No React, DOM or `@deepseek-ai/*` import, so the two contracts can be checked without a
 * browser. The distinction is load-bearing: an absolute epoch field (`expires_at`, a
 * commit timestamp) and a relative duration field (`expires_after_ms`, `validity`) are
 * different facts, and rendering one as the other shows `900000` — a fifteen-minute
 * lifetime — as a date in 1970.
 */

/** Plain-string form of an absolute epoch ms, for tests and display. */
export function formatEpoch(value: number): string {
  return new Date(value).toLocaleString();
}

/** Plain-string form of a relative duration in ms, for tests and display. */
export function formatDuration(value: number): string {
  const s = Math.round(Math.max(0, value) / 1000);
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`;
}
