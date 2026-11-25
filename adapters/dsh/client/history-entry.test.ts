/**
 * The history entry renderer must read the real `HistoryEntry` wire contract.
 *
 * This exists because the field names were once misread (`revision`/`created_at`/`when`
 * instead of `committed_revision`/`operation_id`/`sequence`/`action`/`actor`/`changed`),
 * which silently fell through to the invocation card and showed "Invocation / —". A shape
 * test at the pure classification boundary catches that without a browser.
 */
import { describe, expect, test } from "bun:test";
import { isHistoryEntryShape } from "./workspace.tsx";

describe("history entry shape", () => {
  test("a real HistoryEntry is classified as history", () => {
    expect(isHistoryEntryShape({
      committed_revision: "a".repeat(40),
      operation_id: "op-1",
      sequence: 3,
      action: "record_finding",
      actor: { kind: "owner", ownerId: "o", hostAuthorityId: "h" },
      changed: [{ kind: "object", object_id: "x", object_revision: 1 }],
    })).toBe(true);
  });

  test("an invocation-like record is not classified as history", () => {
    expect(isHistoryEntryShape({ kind: "invocation", title: "T", object_revision: 1 })).toBe(false);
    expect(isHistoryEntryShape({ kind: "artifact", title: "A" })).toBe(false);
  });
});
