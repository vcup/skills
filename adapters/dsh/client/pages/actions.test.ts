/**
 * Pure-logic tests for the owner-surface registry and its derivations.
 *
 * These pin the contract the declarative table promises: every action `management.ts` declares
 * has exactly one spec list, every spec names exactly the management fields (no invented wire
 * field, none missing), no action collapses to raw-JSON-only, and the derivations that used to
 * live in `useEffect`s behave as pure functions.
 *
 * @module adapters/dsh/client/pages/actions.test
 */
import { describe, expect, test } from "bun:test";
import { management, type ManagementAction } from "../management.ts";
import { actionSpecs, effectiveValues, fieldError, specFor } from "./action-forms.tsx";

describe("owner action field registry", () => {
  test("every action in management.ts has a spec", () => {
    const actions = Object.keys(management) as ManagementAction[];
    expect(Object.keys(actionSpecs).sort()).toEqual(actions.slice().sort());
  });

  test("every spec names exactly the management fields for its action (no invented, none missing)", () => {
    for (const action of Object.keys(actionSpecs) as ManagementAction[]) {
      const declared = (management[action] as readonly { name: string }[]).map(field => field.name).slice().sort();
      const specNames = actionSpecs[action].map(spec => spec.name).slice().sort();
      expect(specNames).toEqual(declared);
    }
  });

  test("no action falls back to JSON-only: at least one structured control per action", () => {
    for (const action of Object.keys(actionSpecs) as ManagementAction[]) {
      const kinds = actionSpecs[action].map(spec => spec.kind);
      expect(kinds.some(kind => kind !== "json")).toBe(true);
    }
  });

  test("a rights field never appears twice with the same name in one action", () => {
    for (const action of Object.keys(actionSpecs) as ManagementAction[]) {
      const names = actionSpecs[action].map(spec => spec.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  test("every spec's declared wire format matches management.ts", () => {
    for (const action of Object.keys(actionSpecs) as ManagementAction[]) {
      for (const spec of actionSpecs[action]) {
        const declared = (management[action] as readonly { name: string; format?: "json" | "list" | "number" }[])
          .find(field => field.name === spec.name)?.format;
        expect(spec.format).toBe(declared);
      }
    }
  });

  test("specFor returns the registry's own list", () => {
    for (const action of Object.keys(actionSpecs) as ManagementAction[]) {
      expect(specFor(action)).toBe(actionSpecs[action]);
    }
  });
});

describe("effectiveValues (the useEffect triple, as a pure function)", () => {
  test("push_replica.local_revision is always the trusted snapshot revision", () => {
    expect(effectiveValues("push_replica", { replica_id: "r1" }, { readRevision: "9f".repeat(20) }).local_revision)
      .toBe("9f".repeat(20));
  });

  test("push_replica.local_revision never falls back to a stale operator value", () => {
    const result = effectiveValues("push_replica", { replica_id: "r1", local_revision: "stale" }, { readRevision: "ab".repeat(20) });
    expect(result.local_revision).toBe("ab".repeat(20));
  });

  test("configure_replica defaults credential_handle to none and derives identity from the capability", () => {
    const owner = {
      replica_handles: [{ handle: "cap-1", identity: "remote-id", label: "l", world: "w", kind: "replica", target: "network", deployment_key: "k" }],
    };
    const result = effectiveValues("configure_replica", { destination_handle: "cap-1" }, { owner: owner as never });
    expect(result.credential_handle).toBe("none");
    expect(result.expected_remote_identity).toBe("remote-id");
  });

  test("configure_replica does not override an operator-supplied value", () => {
    const result = effectiveValues("configure_replica", { destination_handle: "cap-1", credential_handle: "kept" }, { owner: undefined });
    expect(result.credential_handle).toBe("kept");
  });

  test("initialize fills the owner read grant and limits, but an operator value wins", () => {
    const owner = { current_owner: { kind: "owner", ownerId: "o-1", hostAuthorityId: "h-1" } };
    const result = effectiveValues("initialize", {}, { owner: owner as never });
    expect(result.initial_grants).toBeDefined();
    expect(result.limits).toBeDefined();
    const cleared = effectiveValues("initialize", { initial_grants: "[]" }, { owner: owner as never });
    expect(cleared.initial_grants).toBe("[]");
  });
});

describe("fieldError (per-field validation)", () => {
  test("a required field with an empty value reports required", () => {
    expect(fieldError({ name: "reason", label: "reason", kind: "text", required: true }, "")).toBe("actionsRequired");
  });

  test("an optional empty field is legal", () => {
    expect(fieldError({ name: "reason", label: "reason", kind: "text", required: false }, "")).toBeUndefined();
  });

  test("malformed JSON reports malformed-json", () => {
    expect(fieldError({ name: "reason", label: "reason", kind: "json", required: true, format: "json" }, "{not json")).toBe("actionsMalformedJson");
  });

  test("a valid JSON object is legal", () => {
    expect(fieldError({ name: "reason", label: "reason", kind: "json", required: true, format: "json" }, "{\"a\":1}")).toBeUndefined();
  });

  test("a list with only whitespace reports empty-list", () => {
    expect(fieldError({ name: "reason", label: "reason", kind: "rights", required: true, format: "list" }, "  , \n ")).toBe("actionsEmptyList");
  });

  test("a non-positive number reports invalid-number", () => {
    expect(fieldError({ name: "reason", label: "reason", kind: "number", required: true, format: "number" }, "0")).toBe("actionsInvalidNumber");
  });

  test("a positive safe integer is legal", () => {
    expect(fieldError({ name: "reason", label: "reason", kind: "number", required: true, format: "number" }, "42")).toBeUndefined();
  });
});
