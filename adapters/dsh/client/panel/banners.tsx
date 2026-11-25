/**
 * The banner slot: abnormal states over a *functional* pane.
 *
 * The split against `states.tsx` is the design's own (direction-c-tab.md §4): states that mean
 * "there is no ledger" replace the body; states that mean "the ledger is here, but something is
 * wrong with it or with how it was read" are banners above it. Every banner carries one name,
 * one sentence and **one** action — a second competing CTA is a spec violation, so the receipt
 * banner offers the receipt read and nothing else.
 *
 * Derivation is a pure function of the controller snapshot, so the shell re-runs it on every
 * render and never latches a banner that the next snapshot has already resolved.
 *
 * @module adapters/dsh/client/panel/banners
 */
import type { ReactNode } from "react";
import type { Snapshot } from "../controller.ts";
import type { Translate } from "../locales.ts";
import { Banner, Button } from "../ui/primitives.tsx";

/** One banner, already fully described: the shell only orders them. */
export interface PaneBanner {
  /** Stable identity for React and for a gate; never localised. */
  readonly id: "unreachable" | "denied" | "uncertain" | "partial" | "error";
  readonly node: ReactNode;
}

/** The actions a banner may offer. Each is a call the shell has already wired. */
export interface BannerActions {
  /** Re-read the catalogue / re-attempt the connection. */
  readonly retry: () => void;
  /** Settle the unconfirmed write by reading its receipt. */
  readonly receipt: () => void;
  /** Continue the partial page. */
  readonly continued: () => void;
  /** Re-read authority after a denial. */
  readonly refreshAccess: () => void;
}

/**
 * Build the banners for the current snapshot.
 *
 * Order is severity-then-consequence: unreachable/denied first (they invalidate the pane's
 * authority), then the ambiguous write (it blocks the *next* write), then the partial page (a
 * property of what is on screen), then a refused read.
 *
 * Pure apart from constructing elements, so a unit test can assert the ids for a given snapshot
 * without a DOM.
 * @param snapshot - the controller's published state.
 * @param t - namespace translator.
 * @param actions - recovery actions, one per banner.
 * @returns the banners in render order; empty for a healthy pane.
 */
export function paneBanners(snapshot: Snapshot, t: Translate, actions: BannerActions): readonly PaneBanner[] {
  const banners: PaneBanner[] = [];
  if (!snapshot.connected) {
    banners.push({
      id: "unreachable",
      node: (
        <Banner
          key="unreachable"
          severity="danger"
          title={t("stateUnreachableTitle")}
          action={<Button variant="primary" size="sm" onClick={actions.retry}>{t("retryNow")}</Button>}
        >
          {snapshot.status === "loading" ? t("statePending") : t("retryWhileDisconnected")}
        </Banner>
      ),
    });
  }
  // `denied` is the archive refusing this principal, not a transport failure, so it is stated
  // separately even while disconnected — the two have different recoveries.
  if (snapshot.connected && snapshot.status === "denied") {
    banners.push({
      id: "denied",
      node: (
        <Banner
          key="denied"
          severity="danger"
          title={t("stateDeniedTitle")}
          action={<Button variant="secondary" size="sm" onClick={actions.refreshAccess}>{t("refresh")}</Button>}
        >
          {t("denied")}
        </Banner>
      ),
    });
  }
  // The ambiguous write is a first-class artifact: it blocks further writes until the receipt is
  // read, so it outranks anything about the page's contents.
  if (snapshot.uncertain_operation !== undefined) {
    banners.push({
      id: "uncertain",
      node: (
        <Banner
          key="uncertain"
          severity="warn"
          title={t("stateUncertainTitle")}
          action={<Button variant="primary" size="sm" busy={snapshot.recovery === "revalidating"} onClick={actions.receipt}>{t("receipt")}</Button>}
        >
          {t("stateUncertainBody")}
        </Banner>
      ),
    });
  }
  if (snapshot.page?.completeness === "partial") {
    banners.push({
      id: "partial",
      node: (
        <Banner
          key="partial"
          severity="warn"
          title={t("statePartialTitle")}
          action={snapshot.page.next_cursor !== undefined ? <Button variant="secondary" size="sm" onClick={actions.continued}>{t("continueAction")}</Button> : undefined}
        >
          {snapshot.page.reason ?? t("statePartialBody")}
        </Banner>
      ),
    });
  }
  // A refusal that is not a denial: the archive named a read failure, or a watch stopped. The
  // status is already "error", and the recovery is the same re-read the catalogue banner uses.
  if (snapshot.connected && snapshot.status === "error" && snapshot.error !== undefined) {
    banners.push({
      id: "error",
      node: (
        <Banner
          key="error"
          severity="danger"
          title={t("stateErrorTitle")}
          action={<Button variant="secondary" size="sm" onClick={actions.retry}>{t("retry")}</Button>}
        >
          {snapshot.error.message}
        </Banner>
      ),
    });
  }
  return banners;
}
