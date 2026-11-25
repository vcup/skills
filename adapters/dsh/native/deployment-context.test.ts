/**
 * The first-run deployment fact, tested where it is actually produced.
 *
 * A first-run owner has to fill `source_descriptor.worldIdentity` before any
 * archive exists, and that value is a *deployment* fact: the Host compares it
 * against the world it was configured with and refuses anything else. Before
 * this projection existed the only ways to obtain it were to read it out of band
 * or to have the user type it, so a pure-UI first run was impossible. The unit
 * tests for the decoder live beside the decoder (`client/protocol.test.ts`); what
 * is tested here is the part only a composed Host can answer:
 *
 *   - the **real** `createProduct` composition answers `ensembleArchive.projects`
 *     with the same `sourceWorld` it was constructed with, and it is not derived
 *     from the Host world, the archive path or a request;
 *   - a request cannot assert a different deployment (the projection is closed,
 *     so an asserted subject or world is refused before the executor runs);
 *   - a non-owner principal never reaches the projection at all.
 *
 * ## Why this runs in a child process
 *
 * `native/product.ts` imports published `@deepseek-ai/*` packages, which belong to
 * a DSH installation rather than to this repository, so this test cannot import it
 * in-process (and must not stub it — a stub would prove nothing about the real
 * composition). It spawns a `bun` child with `NODE_PATH` pointed at an isolated
 * install and drives the real module. Without an install the case skips, and the
 * skip is reported as a skip rather than as a pass: the decode-level contract is
 * covered unconditionally in `client/protocol.test.ts`.
 *
 * @module adapters/dsh/native/deployment-context.test
 */
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { ownerContextView, type OwnerContext } from "../../../modules/ensemble/contracts.ts";

/** The isolated install this Host test needs, or `undefined` when unavailable. */
function resolveInstall(): string | undefined {
  const raw = process.env.DSH_ARCHIVE_SEAM_INSTALL;
  if (raw === undefined || raw.trim() === "") return undefined;
  const absolute = resolve(raw);
  if (!existsSync(join(absolute, "node_modules/@deepseek-ai/cordis/package.json"))) {
    throw new Error(`DSH_ARCHIVE_SEAM_INSTALL=${absolute} is not an isolated DSH install: no @deepseek-ai/cordis`);
  }
  return absolute;
}

const INSTALL = resolveInstall();
const SKIP = INSTALL === undefined;

/** A context the composition accepts, with the Host services it reads. */
const DRIVER = String.raw`
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const install = process.env.DSH_ARCHIVE_SEAM_INSTALL;
const repo = process.env.ENSEMBLE_REPO_ROOT;
const { Context } = await import(join(install, "node_modules/@deepseek-ai/cordis/lib/index.js"));
const { LocalFileSystem } = await import(join(install, "node_modules/@deepseek-ai/dsh-fs-local/lib/index.js"));
const { LocalSubprocessRuntime } = await import(join(install, "node_modules/@deepseek-ai/dsh-subprocess-local/lib/index.js"));
const { LocalSandboxProvider } = await import(join(install, "node_modules/@deepseek-ai/dsh-sandbox-local/lib/index.js"));
const { createProduct } = await import(join(repo, "adapters/dsh/native/product.ts"));
// The Client decoder is plain TypeScript (no published-package import), so the real
// wire answer can be pushed through the exact decoder a browser bundle uses. That is
// what makes this a round-trip claim rather than two independent assertions.
const { decodeOwner, deploymentSourceWorld, locationWorld } = await import(join(repo, "adapters/dsh/client/protocol.ts"));
const work = mkdtempSync(join(tmpdir(), "deployment-context-"));
const source = join(work, "source"); mkdirSync(source);
const archiveSide = join(work, "archive-side"); mkdirSync(archiveSide);
const ctx = new Context();
new LocalFileSystem(ctx, { cwd: source, diffBasisMaxBytes: 1024 });
// The native services the composition reads. These are Host facts the product
// consumes, not product code: nothing below is replaced or faked.
ctx.tools = { register: () => undefined };
ctx.workspaceRegistry = { list: () => [{ id: "workspace-1", path: source, sessionIds: [] }] };
ctx.agents = { get: () => undefined };
ctx.subagents = { rootOf: () => { throw new Error("no native tree in this fixture"); }, listDescendants: async () => [] };
ctx.sessionQuery = { observeSession: async () => ({ inheritedEventCount: 0, events: [], [Symbol.dispose]: () => {} }) };
const product = createProduct(ctx, {
  root: join(work, "archive"),
  hostAuthorityId: "deployment-authority",
  // Deliberately different labels. The acceptance fixture declares them equal, which
  // is exactly why a wrong-world location bug is invisible there.
  hostWorld: "host-b",
  sourceWorld: "source-a",
  factories: {
    subprocess: (group) => new LocalSubprocessRuntime(group),
    sandbox: (group) => new LocalSandboxProvider(group, { runnerCommand: [], runnerFailureSignatures: [], probeTimeoutMs: 1000 }),
  },
});
const signal = new AbortController().signal;
const owner = { peer: { principal: { kind: "owner" } } };
const answer = await product.owner.projects({}, owner, signal);
const spoofedWorld = await product.owner.projects({ deployment: { sourceWorld: "attacker-world" } }, owner, signal);
const spoofedSubject = await product.owner.projects({ current_owner: { kind: "owner", ownerId: "attacker", hostAuthorityId: "attacker" } }, owner, signal);
const anonymous = await product.owner.projects({}, { peer: { principal: { kind: "user" } } }, signal);
const missingRemote = await product.owner.projects({}, undefined, signal);
// Round trip: the *wire* answer a browser would receive, through the Client's own
// decoder and accessors. This is the claim that matters — not that two modules each
// behave, but that what the Host sends is what the Client is allowed to use.
const wire = JSON.parse(JSON.stringify(answer));
const decoded = decodeOwner(wire);
const clientView = deploymentSourceWorld(decoded);
const locationKinds = { source: locationWorld(decoded, "source"), destination: locationWorld(decoded, "destination"), backup: locationWorld(decoded, "backup") };
// Cross-check against the real authorizer, not against a second copy of its rule:
// feeding the SOURCE world to an archive-side kind must be refused by the Host's own
// code, and feeding the ARCHIVE world must be accepted. That is what proves the
// projected value is not merely *a* value but the only correct one.
const { locationAuthorizer } = await import(join(repo, "adapters/dsh/native/locations.ts"));
const fakeFs = {
  resolve: async (path) => ({ path, targetKey: "k:" + path }),
  processPath: (target) => target.path,
  stat: async () => ({ type: "directory" }),
  contains: () => true,
};
const worlds = [
  { identity: "source-a", fs: fakeFs, hostLocal: false, current: () => true },
  { identity: "host-b", fs: fakeFs, hostLocal: true, source: false, current: () => true },
];
const authorize = locationAuthorizer(worlds);
const actor = { kind: "owner", ownerId: "o", hostAuthorityId: "deployment-authority", channel: "authenticated-remote" };
const crossCheck = {};
for (const kind of ["source", "destination", "backup"]) {
  const projected = locationKinds[kind];
  const request = { kind, world: projected.available ? projected.world : "<none>", path: archiveSide };
  const verdict = await authorize(actor, request, signal);
  crossCheck[kind] = { projectedWorld: projected.available ? projected.world : null, hostVerdict: verdict.ok ? "accepted" : verdict.error.code };
}
// The negative that names the bug directly: the source label used for a backup.
const sourceWorldForBackup = await authorize(actor, { kind: "backup", world: "source-a", path: archiveSide }, signal);
console.log(JSON.stringify({
  answer, spoofedWorld, spoofedSubject, anonymous, missingRemote, work,
  clientView, locationKinds, crossCheck,
  sourceWorldForBackup: sourceWorldForBackup.ok ? "accepted" : sourceWorldForBackup.error.code,
}));
`;

interface Answer {
  readonly ok?: boolean;
  readonly value?: {
    readonly deployment?: unknown;
    readonly current_owner?: unknown;
    readonly projects?: readonly unknown[];
  };
  readonly error?: { readonly code?: string };
}

/** One driver report. */
interface Report {
  readonly answer: Answer;
  readonly spoofedWorld: Answer;
  readonly spoofedSubject: Answer;
  readonly anonymous: Answer;
  readonly missingRemote: Answer;
  readonly work: string;
  /** What the Client's own decoder/accessor make of the wire answer. */
  readonly clientView: { readonly available: boolean; readonly sourceWorld?: string; readonly reason?: string };
  /** What `locationWorld` says per kind, from the same decoded answer. */
  readonly locationKinds: Record<"source" | "destination" | "backup", { readonly available: boolean; readonly world?: string; readonly reason?: string }>;
  /** The real authorizer's verdict for the world the Client would send, per kind. */
  readonly crossCheck: Record<"source" | "destination" | "backup", { readonly projectedWorld: string | null; readonly hostVerdict: string }>;
  /** The source label put to an archive-side kind: must be refused by the Host. */
  readonly sourceWorldForBackup: string;
}

/** Run the driver once and return its parsed report. */
function runDriver(install: string): Report {
  const scratch = mkdtempSync(join(tmpdir(), "deployment-context-driver-"));
  const file = join(scratch, "driver.mjs");
  writeFileSync(file, DRIVER);
  const repo = resolve(import.meta.dir, "../../..");
  const run = spawnSync(process.execPath, [file], {
    encoding: "utf8",
    // A real install, resolved the way a Host resolves it, for a module that lives
    // in this repository. No shim and no copied source: the file under test is the
    // file that ships.
    env: { ...process.env, DSH_ARCHIVE_SEAM_INSTALL: install, NODE_PATH: join(install, "node_modules"), ENSEMBLE_REPO_ROOT: repo },
    timeout: 120_000,
  });
  if (run.status !== 0) throw new Error(`the composition driver failed (exit ${run.status}): ${run.stdout}${run.stderr}`);
  const last = run.stdout.trim().split("\n").at(-1)!;
  return JSON.parse(last) as ReturnType<typeof runDriver>;
}

describe("the composed Host reports both deployment worlds, distinctly", () => {
  test.skipIf(SKIP)("projects answers both configured worlds, and cannot be told a different one", () => {
    const report = runDriver(INSTALL as string);

    // The real answer: both declarations, each from its own configuration value.
    expect(report.answer.ok).toBe(true);
    expect(report.answer.value?.deployment).toEqual({ sourceWorld: "source-a", archiveWorld: "host-b" });
    // Distinctness is the point — a swapped or copied projection would pass a test
    // that used one label for both fields.
    const deployment = report.answer.value?.deployment as { sourceWorld: string; archiveWorld: string };
    expect(deployment.sourceWorld).not.toBe(deployment.archiveWorld);
    // Neither is a path, and neither leaks the fixture's directory.
    expect(JSON.stringify(deployment)).not.toContain(report.work);
    expect(JSON.stringify(deployment)).not.toContain("/");

    // A request that asserts a deployment is refused *before* the executor runs.
    // Without the closed request shape this would have been an echo of caller text
    // — the difference between a deployment fact and a guess.
    expect(report.spoofedWorld.ok).toBe(false);
    expect(report.spoofedWorld.error?.code).toBe("invalid_input");
    expect(report.spoofedWorld.value).toBeUndefined();

    // The same closedness already promised for the owner subject still holds.
    expect(report.spoofedSubject.ok).toBe(false);
    expect(report.spoofedSubject.error?.code).toBe("invalid_input");
    expect(report.spoofedSubject.value).toBeUndefined();
  }, 180_000);

  test.skipIf(SKIP)("the wire answer the browser receives fills each location kind correctly", () => {
    // The claim a UI author actually depends on: Host answer → JSON on the wire →
    // the Client's own closed decoder → per-kind worlds. Asserted on the serialised
    // answer, so nothing in-process can make it pass.
    const report = runDriver(INSTALL as string);
    expect(report.clientView).toEqual({ available: true, sourceWorld: "source-a" });
    expect(report.locationKinds.source).toEqual({ available: true, world: "source-a" });
    expect(report.locationKinds.destination).toEqual({ available: true, world: "host-b" });
    expect(report.locationKinds.backup).toEqual({ available: true, world: "host-b" });
  }, 180_000);

  test.skipIf(SKIP)("the real authorizer accepts exactly the projected world, and refuses the other", () => {
    // This is what makes the previous case meaningful: the values are not merely
    // self-consistent, they are the values the Host's own `locationAuthorizer`
    // accepts. If the projection ever sent the source label to an archive kind, the
    // cross-check below would come back `not_authorized` and this test would fail.
    const report = runDriver(INSTALL as string);
    expect(report.crossCheck).toEqual({
      source: { projectedWorld: "source-a", hostVerdict: "accepted" },
      destination: { projectedWorld: "host-b", hostVerdict: "accepted" },
      backup: { projectedWorld: "host-b", hostVerdict: "accepted" },
    });
    // And the specific mistake a user had to make before this field existed: copying
    // the source world into an archive-side selection. The Host refuses it, which is
    // why the Client must never do it on the user's behalf.
    expect(report.sourceWorldForBackup).toBe("not_authorized");
  }, 180_000);

  test.skipIf(SKIP)("a non-owner or an absent invocation never reaches the projection", () => {
    const report = runDriver(INSTALL as string);
    for (const answer of [report.anonymous, report.missingRemote]) {
      expect(answer.ok).toBe(false);
      expect(answer.error?.code).toBe("not_authorized");
      // No context at all was built, so no deployment fact left the Host either.
      expect(answer.value).toBeUndefined();
    }
  }, 180_000);
});

describe("ownerContextView", () => {
  /** A registry-shaped context: it is storage-derived and carries no deployment. */
  const base: OwnerContext = {
    capabilities: ["read", "initialize"],
    root_handles: ["default"],
    source_handles: [],
    destination_handles: [],
    projects: [],
    current_owner: { kind: "owner", ownerId: "owner-1", hostAuthorityId: "host-1" },
  };

  test("the deployment facts come from the caller's declaration, never from the storage-derived context", () => {
    // A store that (incorrectly) carried its own `deployment` must not win: the
    // second argument is the only source, which is what makes the projected values
    // the same ones the Host enforces.
    const stale = { ...base, deployment: { sourceWorld: "stale-source", archiveWorld: "stale-archive" } } as OwnerContext;
    expect(ownerContextView(stale, { sourceWorld: "declared-source", archiveWorld: "declared-archive" }))
      .toEqual({ ...base, deployment: { sourceWorld: "declared-source", archiveWorld: "declared-archive" } });
  });

  test("the two worlds are projected independently, never copied from one another", () => {
    // Distinct inputs produce distinct outputs; if `archiveWorld` were derived from
    // `sourceWorld` (the substitution this change exists to prevent) this fails.
    const view = ownerContextView(base, { sourceWorld: "s", archiveWorld: "a" });
    expect(view.deployment).toEqual({ sourceWorld: "s", archiveWorld: "a" });

    // A declaration without an archive world omits the field rather than inventing it.
    const partial = ownerContextView(base, { sourceWorld: "s" });
    expect(partial.deployment).toEqual({ sourceWorld: "s" });
    expect("archiveWorld" in (partial.deployment ?? {})).toBe(false);
  });

  test("the projection is closed: unexpected fields on the input are not forwarded", () => {
    const noisy = { ...base, extra: "must not reach a browser" } as unknown as OwnerContext;
    const view = ownerContextView(noisy, { sourceWorld: "declared" }) as unknown as Record<string, unknown>;
    expect(Object.keys(view).sort()).toEqual(["capabilities", "current_owner", "deployment", "destination_handles", "projects", "root_handles", "source_handles"]);
  });

  test("the input is not mutated and arrays are copied", () => {
    const view = ownerContextView(base, { sourceWorld: "declared" });
    expect(base).not.toHaveProperty("deployment");
    expect(view.capabilities).not.toBe(base.capabilities);
    expect(view.deployment).toEqual({ sourceWorld: "declared" });
  });
});
