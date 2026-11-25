/**
 * Atomically bind a submitted request to its own outcome.
 *
 * The rule the UI must not break: a commit result may only be paired with the frozen
 * request of the **same** submit. A successful `grant` advances the authorization epoch,
 * so the pairing can never be "current epoch equals submitted epoch" — that hides the
 * very success it is meant to confirm. It also must not be "action and project match":
 * while a new submit is pending (or after it fails), the previous outcome is still in the
 * snapshot and would be mislabelled with the new request.
 *
 * The pairing is therefore done at the moment `submit()` resolves, against the live
 * snapshot the controller has just published. `bindOnSuccess` is the pure decision:
 * nothing to pair while still submitting; a failure pairs nothing; only a completed,
 * error-free, outcome-bearing snapshot binds the pending request to that outcome.
 *
 * **Invariant this module trusts (do not weaken):** `bindOnSuccess` looks only at
 * `{submitting, error, outcome}` and cannot tell *which* submit produced the outcome.
 * It is safe only because every route to "confirm" goes through `controller.prepare()`,
 * which publishes `outcome: undefined, result: undefined`. A future change to `prepare()`
 * (or a new path to `submit()`) that leaves a previous outcome in the snapshot would let
 * this function pair a new request with a stale outcome. The binding deliberately trusts
 * that invariant instead of re-deriving the submit that produced the outcome.
 */
import type { Fields } from "./protocol.ts";
import type { OperationOutcome, Snapshot } from "./controller.ts";

/** The frozen request of a submit the UI has not yet paired with its outcome. */
export interface PendingSubmit {
  readonly request: Fields;
  readonly project_id: string;
  readonly action: string;
}

/** A frozen request paired with the outcome the same submit produced. */
export interface BoundSubmit extends PendingSubmit {
  readonly outcome: OperationOutcome;
}

/**
 * Decide whether `pending` may be paired with the just-observed `snapshot`.
 *
 * @param pending - the request captured at confirm time, or undefined when none.
 * @param snapshot - the live controller snapshot read *after* `submit()` resolved.
 * @returns the bound pair, or undefined when nothing may be paired.
 */
export function bindOnSuccess(
  pending: PendingSubmit | undefined,
  snapshot: Pick<Snapshot, "submitting" | "error" | "outcome">,
): BoundSubmit | undefined {
  if (pending === undefined) return undefined;
  if (snapshot.submitting) return undefined;
  if (snapshot.error !== undefined) return undefined;
  if (snapshot.outcome === undefined) return undefined;
  return { ...pending, outcome: snapshot.outcome };
}

/** A summary is shown only while the snapshot still carries the exact bound outcome. */
export function isCurrent(bound: BoundSubmit | undefined, outcome: OperationOutcome | undefined): bound is BoundSubmit {
  return bound !== undefined && outcome === bound.outcome;
}
