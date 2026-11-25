/**
 * The commit summary must describe the frozen preview request, not the live form.
 *
 * These tests assert the two invariants the summary exists for:
 * 1. Frozen-request consistency: the summary reads `request.payload` — the exact object
 *    `controller.prepare` stored and `submit()` sends — so it can never show action A while
 *    committing action B. Each test builds a request and checks the summary's lines carry
 *    values that literally appear in that same payload.
 * 2. Honest fallback: unknown fields are shown as stable technical values, not invented
 *    prose about purpose/authority.
 */
import { describe, expect, test } from "bun:test";
import { commitSummary } from "./preview-summary.ts";
import type { Fields } from "./protocol.ts";

const t = (key: string): string => key;

function request(action: string, payload: unknown): Fields {
  return { action, payload: payload as Fields, operation_id: "op-1", expected_revision: "absent" };
}

describe("commitSummary frozen-request consistency", () => {
  test("initialize summary names the exact source descriptor, grants and limits in the payload", () => {
    const payload = {
      source_descriptor: { worldIdentity: "source-a", nativeWorkspaceRef: "ws-1", canonicalAddress: "/host/one" },
      initial_grants: [{ subject: { kind: "owner", ownerId: "o-1", hostAuthorityId: "h-1" }, rights: ["read"], scope: { kind: "project" } }],
      limits: { inline_input_bytes: 65536, response_bytes: 1048576, artifact_bytes: 10485760, upload_chunk_bytes: 65536, upload_total_bytes: 104857600, concurrent_uploads: 4, page_items: 100 },
      root_handle: "default",
    };
    const summary = commitSummary(request("initialize", payload), t);
    expect(summary.title).toBe("initialize");
    const text = JSON.stringify(summary.lines);
    expect(text).toContain("source-a");
    expect(text).toContain("ws-1");
    expect(text).toContain("read");
    expect(text).toContain("65536");
    expect(text).toContain("100");
  });

  test("grant summary shows the exact subject/rights/scope, and a human expires time", () => {
    const payload = { subject: { kind: "session", sessionId: "s-1", rootSessionId: "r-1" }, rights: ["read", "open"], scope: { kind: "project" }, expires_at: 1_795_500_000_000 };
    const summary = commitSummary(request("grant", payload), t);
    const text = JSON.stringify(summary.lines);
    expect(text).toContain("s-1");
    expect(text).toContain("read, open");
    // scope is rendered as its JSON string, so the summary line literally carries it.
    expect(summary.lines.some(line => line.value === '{"kind":"project"}')).toBe(true);
    // A human date, not a raw epoch ms, is the primary display for expiry.
    expect(text).not.toContain("1795500000000");
  });

  test("revoke summary carries the opaque grant id and reason verbatim", () => {
    const payload = { grant_id: "grant-abc", reason: "rotated" };
    const summary = commitSummary(request("revoke", payload), t);
    const text = JSON.stringify(summary.lines);
    expect(text).toContain("grant-abc");
    expect(text).toContain("rotated");
  });

  test("pause/resume/takeover summaries carry reason and target ids verbatim", () => {
    expect(JSON.stringify(commitSummary(request("pause", { reason: "freeze" }), t).lines)).toContain("freeze");
    expect(JSON.stringify(commitSummary(request("resume", { reason: "unfreeze", diagnostic_ref: { kind: "native_event", session_id: "s", event_seq: 0 } }), t).lines)).toContain("unfreeze");
    expect(JSON.stringify(commitSummary(request("takeover", { invocation_id: "inv-1", new_lead_session_id: "lead-2", reason: "handoff" }), t).lines)).toContain("inv-1");
  });

  test("an unknown action yields no invented prose, only its action label", () => {
    const summary = commitSummary(request("unknown_action", { anything: 1 }), t);
    expect(summary.title).toBe("unknown_action");
    expect(summary.lines).toEqual([]);
  });
});
