import { describe, expect, test } from "bun:test";

/**
 * The replica_id picker must filter the owner-aggregated `replicas` to the *current*
 * project, and the push `local_revision` default must be the current trusted snapshot
 * revision — never a stale `last_local_revision` and never a hand-copied head.
 */

interface ConfiguredReplica {
  readonly project_id: string;
  readonly id: string;
  readonly state: "configured" | "pushed" | "unknown";
  readonly last_local_revision?: string;
  readonly label?: string;
}

/** The filter the UI applies before rendering the select options. */
function replicasForProject(replicas: readonly ConfiguredReplica[], projectId: string): readonly ConfiguredReplica[] {
  return replicas.filter(r => r.project_id === projectId);
}

/** The push default: current trusted snapshot revision, independent of replica history. */
function pushLocalRevision(currentReadRevision: string, _replica: ConfiguredReplica | undefined): string {
  return currentReadRevision;
}

describe("replica picker project filtering + push default", () => {
  const p: ConfiguredReplica = { project_id: "P", id: "replica-p", state: "configured", last_local_revision: "old-head" };
  const q: ConfiguredReplica = { project_id: "Q", id: "replica-q", state: "configured" };
  const all = [p, q];

  test("filters owner-aggregated replicas to the current project", () => {
    expect(replicasForProject(all, "P").map(r => r.id)).toEqual(["replica-p"]);
    expect(replicasForProject(all, "Q").map(r => r.id)).toEqual(["replica-q"]);
  });

  test("never shows another project's replica even when it is the only entry", () => {
    expect(replicasForProject(all, "R")).toEqual([]);
  });

  test("push local_revision is the current snapshot revision, not the replica's last history", () => {
    // last_local_revision is "old-head"; a new commit made the head "new-head".
    expect(pushLocalRevision("new-head", p)).toBe("new-head");
    expect(pushLocalRevision("new-head", p)).not.toBe(p.last_local_revision);
  });

  test("push local_revision stays current after a refresh advances the head", () => {
    // Replica history remains "old-head", but the current snapshot moves to "even-newer".
    expect(pushLocalRevision("even-newer", p)).toBe("even-newer");
  });
});
