/**
 * Read-query construction shared by the renderer and its tests.
 *
 * No React, DOM or `@deepseek-ai/*` import, so the wire shape a form produces can be
 * asserted directly.
 */
import type { Query } from "./protocol.ts";

/**
 * Build the `lessons` query from the form inputs. `task_context` is always present with
 * all three fields, because the backend treats an empty context as "unknown
 * applicability" — never omitted, never a fabricated match.
 */
export function lessonQuery(input: { task: string; search: string; domain: string; status: string }): Extract<Query, { kind: "lessons" }> {
  const task_types = input.task.split(",").map(x => x.trim()).filter(Boolean);
  return {
    kind: "lessons",
    task_context: { task_types, interface_versions: [], required_capabilities: [] },
    status: input.status as "supported" | "proposed" | "contested" | "retired",
    ...(input.search ? { text: input.search } : {}),
    ...(input.domain ? { domain_id: input.domain } : {}),
  };
}
