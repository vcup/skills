/**
 * Pure-logic tests for the environment section's derivations.
 *
 * These pin the rules the section must not lose:
 *  - "not read" and "this Host does not report preferences" are different answers;
 *  - an unsettled application is found from the ledger, never invented;
 *  - a native target's status maps to a tone with text (never colour alone).
 *
 * Nothing here asserts markup: as with every other client test, the section's render is verified
 * by the static harness and the browser gate, while these pin the derivations that decide *what*
 * it may say.
 *
 * @module adapters/dsh/client/pages/environment-section.test
 */
import { describe, expect, test } from "bun:test";
import type { Snapshot } from "../controller.ts";
import { applyTone, environmentShape, fieldRecords, fieldStrings, unsettledApplication } from "./environment-section.tsx";

const snapshot = (environment?: Record<string, unknown>): Snapshot => ({
  connected: true, watching: true, status: "ready", projects: [], loading: false, submitting: false, view: "work",
  ...(environment === undefined ? {} : { environment: environment as never }),
});

describe("environmentShape", () => {
  test("no ledger read yet is 'unread', not 'unsupported'", () => {
    expect(environmentShape(snapshot())).toBe("unread");
  });

  test("an answer without both revisions is 'unsupported'", () => {
    expect(environmentShape(snapshot({ read_revision: "e".repeat(40) }))).toBe("unsupported");
    expect(environmentShape(snapshot({ desired_revision: "d".repeat(40) }))).toBe("unsupported");
    expect(environmentShape(snapshot({ native_targets: ["settings"] }))).toBe("unsupported");
  });

  test("both revisions present is 'supported'", () => {
    expect(environmentShape(snapshot({ read_revision: "e".repeat(40), desired_revision: "d".repeat(40) }))).toBe("supported");
  });
});

describe("wire subsets", () => {
  test("fieldRecords keeps only objects, in order", () => {
    expect(fieldRecords([{ id: "a" }, "x", 3, null, { id: "b" }])).toEqual([{ id: "a" }, { id: "b" }]);
    expect(fieldRecords(undefined)).toEqual([]);
    expect(fieldRecords({ id: "a" })).toEqual([]);
  });

  test("fieldStrings keeps only strings, in order", () => {
    expect(fieldStrings(["settings", 2, { id: "a" }, "cli"])).toEqual(["settings", "cli"]);
    expect(fieldStrings(undefined)).toEqual([]);
  });
});

describe("unsettledApplication", () => {
  test("returns the newest application with a pending or unknown target", () => {
    const settled = { operation_id: "op-1", targets: [{ target_id: "a", status: "applied" }] };
    const unsettled = { operation_id: "op-2", targets: [{ target_id: "a", status: "unknown" }] };
    expect(unsettledApplication([settled, unsettled])).toBe(unsettled);
  });

  test("returns undefined when every target is settled", () => {
    expect(unsettledApplication([{ operation_id: "op-1", targets: [{ target_id: "a", status: "applied" }, { target_id: "b", status: "failed" }] }])).toBeUndefined();
    expect(unsettledApplication([])).toBeUndefined();
  });

  test("a malformed application is skipped rather than claimed", () => {
    expect(unsettledApplication([{ operation_id: "op-1" }, { operation_id: "op-2", targets: [{ target_id: "a", status: "pending" }] }]))
      .toEqual({ operation_id: "op-2", targets: [{ target_id: "a", status: "pending" }] });
  });
});

describe("applyTone", () => {
  test("each reported status has a tone, and an unknown word is neutral", () => {
    expect(applyTone("applied")).toBe("ok");
    expect(applyTone("failed")).toBe("danger");
    expect(applyTone("unknown")).toBe("warn");
    expect(applyTone("pending")).toBe("info");
    expect(applyTone(undefined)).toBe("neutral");
    expect(applyTone("something-new")).toBe("neutral");
  });
});
