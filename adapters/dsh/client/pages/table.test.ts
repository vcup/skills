/**
 * The page views' pure logic: ordering, shaping, and the query identity the read cache uses.
 *
 * Component-free on purpose. Everything checked here decides what a reader sees — which row
 * is first, what a commit chain's order is, whether a record's body is readable — and none of
 * it needs a DOM, a Host or a controller. The views' markup is verified by the screenshots,
 * not by asserting on rendered trees.
 *
 * @module adapters/dsh/client/pages/table.test
 */
import { describe, expect, test } from "bun:test";

import {
  actorLabel, byteCount, changedCount, changedRefs, excerpt, flatRecord, idOf, invocationRank,
  orderHistory, orderInvocations, pageKey, queryKey, refLabel, revisionOf, sequenceOf, shortId, stateTone,
  titleOf,
} from "./table.ts";
import type { Fields } from "../protocol.ts";

const invocation = (id: string, lifecycle: string, extra: Fields = {}): Fields => ({
  id, kind: "invocation", object_revision: 1, lifecycle, ...extra,
});

describe("record shaping", () => {
  test("lifts body fields and keeps the envelope authoritative", () => {
    const flat = flatRecord({ id: "inv_1", kind: "invocation", object_revision: 4, body: { title: "Ship it", goal: "g" } });
    expect(flat.title).toBe("Ship it");
    expect(flat.goal).toBe("g");
    expect(flat.id).toBe("inv_1");
    expect(flat.object_revision).toBe(4);
  });

  test("an envelope id is never shadowed by a body id", () => {
    const flat = flatRecord({ id: "outer", body: { id: "inner" } });
    expect(flat.id).toBe("outer");
  });

  test("unwraps a lesson match before flattening its record", () => {
    const flat = flatRecord({ lesson: { id: "les_1", kind: "lesson", body: { title: "Await the signal" } }, status: "supported", applicability: "unknown" });
    expect(flat.title).toBe("Await the signal");
    expect(flat.status).toBe("supported");
    expect(flat.applicability).toBe("unknown");
  });

  test("a record with no body is returned unchanged", () => {
    const item: Fields = { committed_revision: "a".repeat(40), action: "artifact.put", sequence: 3 };
    expect(flatRecord(item)).toEqual(item);
  });

  test("titles and ids fall back without inventing a name", () => {
    expect(idOf({ object_id: "obj_1" })).toBe("obj_1");
    expect(idOf({ invocation_id: "inv_1" })).toBe("inv_1");
    expect(titleOf({ summary: "s" })).toBe("s");
    expect(titleOf({ id: "only-id" })).toBe("only-id");
    expect(titleOf({})).toBeUndefined();
  });

  test("revisions and sequences reject non-integers", () => {
    expect(revisionOf({ object_revision: 3 })).toBe(3);
    expect(revisionOf({ object_revision: 3.5 })).toBeUndefined();
    expect(sequenceOf({})).toBe(Number.MAX_SAFE_INTEGER);
  });

  test("actor labels distinguish owner from session and stay short", () => {
    expect(actorLabel({ kind: "owner", ownerId: "owner-7c1f2a4c", hostAuthorityId: "h" })).toBe("owner · owner-7c");
    expect(actorLabel({ kind: "session", sessionId: "sess-111111", rootSessionId: "sess-111111" })).toBe("session · sess-111");
    expect(actorLabel(undefined)).toBeUndefined();
    expect(actorLabel("not an actor")).toBeUndefined();
  });

  test("short ids keep both ends only when they must", () => {
    expect(shortId("inv_1")).toBe("inv_1");
    expect(shortId("a".repeat(40))).toBe(`${"a".repeat(10)}…aaaa`);
  });

  test("excerpts collapse whitespace and cut on a boundary", () => {
    expect(excerpt("  a\n b  ", 20)).toBe("a b");
    expect(excerpt("one two three four", 10)).toBe("one two…");
    expect(excerpt("short", 10)).toBe("short");
    expect(excerpt(undefined, 10)).toBeUndefined();
    expect(excerpt("   ", 10)).toBeUndefined();
  });

  test("byte counts stay in SI units", () => {
    expect(byteCount(120)).toBe("120 B");
    expect(byteCount(3120)).toBe("3.1 KB");
    expect(byteCount(2_500_000)).toBe("2.5 MB");
    expect(byteCount(-1)).toBe("—");
  });

  test("ref labels name an object at its revision", () => {
    expect(refLabel({ id: "obj", object_revision: 2 })).toBe("obj@2");
    expect(refLabel({ id: "obj" })).toBe("obj");
    expect(refLabel({})).toBeUndefined();
  });
});

describe("work list ordering", () => {
  test("active, then paused or blocked, then the rest", () => {
    expect(invocationRank("active")).toBe(0);
    expect(invocationRank("paused")).toBe(1);
    expect(invocationRank("blocked")).toBe(1);
    expect(invocationRank("completed")).toBe(2);
    expect(invocationRank(undefined)).toBe(2);
  });

  test("groups without disturbing order inside a group", () => {
    const rows = [
      invocation("done-1", "completed"),
      invocation("paused-1", "paused"),
      invocation("active-1", "active"),
      invocation("done-2", "abandoned"),
      invocation("active-2", "active"),
    ];
    expect(orderInvocations(rows).map(row => row.id)).toEqual(["active-1", "active-2", "paused-1", "done-1", "done-2"]);
  });

  test("the archive's order survives a second call", () => {
    const rows = [invocation("b", "active"), invocation("a", "active")];
    expect(orderInvocations(orderInvocations(rows)).map(row => row.id)).toEqual(["b", "a"]);
  });

  test("an empty list stays empty", () => {
    expect(orderInvocations([])).toEqual([]);
  });
});

describe("history chain ordering", () => {
  const entry = (sequence: number, action: string): Fields => ({
    committed_revision: action.padEnd(40, "0"), action, sequence, changed: [],
  });
  const unsequenced = (action: string): Fields => ({ committed_revision: action.padEnd(40, "0"), action, changed: [] });

  test("newest first by archived sequence", () => {
    const chain = orderHistory([entry(41, "b"), entry(43, "c"), entry(42, "a")]);
    expect(chain.map(item => item.action)).toEqual(["c", "a", "b"]);
  });

  test("a continuation that arrives out of order is still newest first", () => {
    const first = [entry(10, "x"), entry(9, "y")];
    const continued = [...first, entry(11, "z")];
    expect(orderHistory(continued).map(item => item.action)).toEqual(["z", "x", "y"]);
  });

  test("entries without a sequence keep page order and sink below the ordered ones", () => {
    const chain = orderHistory([unsequenced("no-seq-1"), entry(5, "seq"), unsequenced("no-seq-2")]);
    expect(chain.map(item => item.action)).toEqual(["seq", "no-seq-1", "no-seq-2"]);
  });

  test("changed counts and refs read only real object refs", () => {
    const item: Fields = { changed: [{ kind: "object", object_id: "a", object_revision: 1 }, { kind: "object", object_id: "b" }, "junk", { object_id: 7 }] };
    expect(changedCount(item)).toBe(4);
    expect(changedRefs(item)).toEqual(["a@1", "b"]);
    expect(changedCount({})).toBe(0);
    expect(changedRefs({ changed: "not a list" })).toEqual([]);
  });
});

describe("status tone", () => {
  test("names the three tonal families and defaults to neutral", () => {
    expect(stateTone("passed")).toBe("ok");
    expect(stateTone("proposed")).toBe("warn");
    expect(stateTone("failed")).toBe("danger");
    expect(stateTone("whatever-the-archive-says")).toBe("neutral");
    expect(stateTone(undefined)).toBe("neutral");
  });

  test("is case-insensitive", () => {
    expect(stateTone("ACTIVE")).toBe("ok");
  });
});

describe("query identity", () => {
  test("key order does not change the identity", () => {
    expect(queryKey({ kind: "list", object_kind: "invocation" })).toBe(queryKey({ object_kind: "invocation", kind: "list" } as never));
  });

  test("a continuation is the same read", () => {
    expect(queryKey({ kind: "list", object_kind: "artifact", cursor: "10" })).toBe(queryKey({ kind: "list", object_kind: "artifact" }));
  });

  test("a different filter is a different read", () => {
    expect(queryKey({ kind: "list", object_kind: "artifact" })).not.toBe(queryKey({ kind: "list", object_kind: "attempt" }));
    expect(queryKey({ kind: "history", object_id: "a" })).not.toBe(queryKey({ kind: "history", object_id: "b" }));
  });

  test("undefined has its own key, and the project is part of the page key", () => {
    expect(queryKey(undefined)).toBe("");
    expect(pageKey("p1", { kind: "list", object_kind: "artifact" })).not.toBe(pageKey("p2", { kind: "list", object_kind: "artifact" }));
  });
});
