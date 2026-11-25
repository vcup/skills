/**
 * Time rendering: absolute epoch fields become a date+relative, relative-duration fields
 * become a human duration — never the reverse. A regression here would show `900000` (a
 * 15-minute lifetime) as a 1970 date, which is the exact bug this pins.
 */
import { describe, expect, test } from "bun:test";
import { formatEpoch, formatDuration } from "./workspace.tsx";

describe("time formatting", () => {
  test("an absolute epoch timestamp renders a date, not a raw ms", () => {
    const ms = Date.UTC(2026, 10, 24, 12, 0, 0);
    const text = formatEpoch(ms);
    expect(text).not.toContain(String(ms));
    expect(text.length).toBeGreaterThan(0);
  });

  test("a relative duration renders seconds/minutes, never a date", () => {
    expect(formatDuration(900_000)).toBe("15m");
    expect(formatDuration(60_000)).toBe("1m");
    expect(formatDuration(5_000)).toBe("5s");
  });

  test("a relative duration is never treated as an epoch", () => {
    const asEpoch = new Date(900_000).getUTCFullYear();
    // 900000ms after epoch is 1970; a duration must not become that.
    expect(formatDuration(900_000)).not.toContain(String(asEpoch));
  });
});
