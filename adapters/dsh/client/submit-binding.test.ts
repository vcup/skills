import { describe, expect, test } from "bun:test";
import { bindOnSuccess, isCurrent, type BoundSubmit, type PendingSubmit } from "./submit-binding.ts";
import type { OperationOutcome, Snapshot } from "./controller.ts";
import type { Fields } from "./protocol.ts";

const grant = (rights: readonly string[], subject = "session"): Fields => ({
  action: "grant",
  payload: { subject: { kind: "session", sessionId: subject, rootSessionId: subject }, rights: [...rights], scope: { kind: "project" } },
  operation_id: `op-${rights.join("")}`,
});

const committed = (revision: string): OperationOutcome => ({ kind: "committed", action: "grant", revision });

function snapshot(patch: { submitting?: boolean; error?: Snapshot["error"]; outcome?: OperationOutcome | undefined }): Parameters<typeof bindOnSuccess>[1] {
  return { submitting: patch.submitting ?? false, error: patch.error, outcome: patch.outcome };
}

describe("submit-binding", () => {
  test("binds a completed, error-free, outcome-bearing submit to its own request", () => {
    const pending: PendingSubmit = { request: grant(["read"]), project_id: "p1", action: "grant" };
    const outcome = committed("r1");
    const bound = bindOnSuccess(pending, snapshot({ outcome }));
    expect(bound).toEqual({ ...pending, outcome });
    expect(isCurrent(bound, outcome)).toBe(true);
  });

  test("does NOT bind while still submitting", () => {
    const pending: PendingSubmit = { request: grant(["read"]), project_id: "p1", action: "grant" };
    expect(bindOnSuccess(pending, snapshot({ submitting: true, outcome: committed("r1") }))).toBeUndefined();
  });

  test("does NOT bind on failure (error present)", () => {
    const pending: PendingSubmit = { request: grant(["read"]), project_id: "p1", action: "grant" };
    expect(bindOnSuccess(pending, snapshot({ error: { code: "invalid_input", message: "x" }, outcome: committed("r1") }))).toBeUndefined();
  });

  test("does NOT bind when no outcome is present", () => {
    const pending: PendingSubmit = { request: grant(["read"]), project_id: "p1", action: "grant" };
    expect(bindOnSuccess(pending, snapshot({}))).toBeUndefined();
  });

  test("a stale outcome never pairs with a new request after a new submit resolves", () => {
    // Outcome A is in the snapshot; then a *new* submit B resolves with its own outcome B.
    const a: BoundSubmit = { request: grant(["lead"], "A"), project_id: "p1", action: "grant", outcome: committed("rA") };
    const pendingB: PendingSubmit = { request: grant(["read"], "B"), project_id: "p1", action: "grant" };
    const outcomeB = committed("rB");
    const boundB = bindOnSuccess(pendingB, snapshot({ outcome: outcomeB }));
    expect(boundB?.outcome).toBe(outcomeB);
    // The old bound pair is no longer current once the snapshot outcome is B.
    expect(isCurrent(a, outcomeB)).toBe(false);
    expect(isCurrent(boundB, outcomeB)).toBe(true);
  });

  test("epoch advance does not break the pairing (grant success bumps epoch)", () => {
    // The snapshot's outcome is what the same submit produced; the epoch is irrelevant here.
    const pending: PendingSubmit = { request: grant(["read"]), project_id: "p1", action: "grant" };
    const outcome = committed("r2");
    const bound = bindOnSuccess(pending, snapshot({ outcome }));
    expect(bound?.outcome).toBe(outcome);
    // No epoch in the binding at all — the pairing is by outcome identity, not epoch.
    expect(isCurrent(bound, outcome)).toBe(true);
  });
});
