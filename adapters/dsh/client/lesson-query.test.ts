/**
 * The lessons form must always send a `task_context` object with all three fields, even
 * when the user leaves task types blank — the backend treats an empty context as "unknown
 * applicability, evaluate before use", and it must never be omitted, or the query would be
 * rejected for a missing required object while the UI shows an optional field.
 */
import { describe, expect, test } from "bun:test";
import { lessonQuery } from "./query-builder.ts";

describe("lesson query construction", () => {
  test("blank task input still sends a task_context with all three empty arrays", () => {
    const query = lessonQuery({ task: "", search: "", domain: "", status: "supported" });
    expect(query).toMatchObject({
      kind: "lessons",
      status: "supported",
      task_context: { task_types: [], interface_versions: [], required_capabilities: [] },
    });
    expect("task_context" in query).toBe(true);
  });

  test("non-empty task input preserves all three fields with split types", () => {
    const query = lessonQuery({ task: "cache, review", search: "", domain: "", status: "proposed" });
    expect(query.task_context).toEqual({ task_types: ["cache", "review"], interface_versions: [], required_capabilities: [] });
  });

  test("unknown applicability is the honest default, not a false 'matched'", () => {
    const query = lessonQuery({ task: "", search: "", domain: "", status: "supported" });
    expect(query.task_context.task_types).toEqual([]);
  });
});
