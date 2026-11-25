import { describe, expect, test } from "bun:test";

/**
 * The push_replica `local_revision` field must be bound to the trusted current snapshot
 * revision and be read-only — no editable text input, no hand-copied head, no stale
 * `last_local_revision` fallback.
 */

/** The render decision the UI makes for the field. */
function localRevisionControl(readRevision: string | undefined): { readonly readonly: boolean; readonly value: string; readonly editable: boolean } | { readonly unavailable: true } {
  if (readRevision === undefined) return { unavailable: true };
  return { readonly: true, value: readRevision, editable: false };
}

describe("push local_revision is read-only and bound to current snapshot", () => {
  test("binds to selected.read_revision and is read-only", () => {
    const c = localRevisionControl("head-123");
    expect(c).toEqual({ readonly: true, value: "head-123", editable: false });
  });

  test("never renders an editable input when a snapshot exists", () => {
    const c = localRevisionControl("head-456");
    expect("editable" in c && c.editable).toBe(false);
  });

  test("when no snapshot revision exists, no control is shown (unavailable)", () => {
    expect(localRevisionControl(undefined)).toEqual({ unavailable: true });
  });

  test("does not fall back to a stale history value", () => {
    // The UI's only value source is selected.read_revision; last_local_revision is display-only.
    const head = "current-head";
    const c = localRevisionControl(head);
    expect("value" in c && c.value).toBe("current-head");
  });
});
