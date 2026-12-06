/**
 * What Caw's panel (CawPanel) lists and where its acts land: the live fleet
 * (`liveFeed`, NeedsCaw's). The panel reads nothing else.
 */

import type { RebalanceNotice } from "@cawco/core/accounts";
import type { ArtifactNeedNotice } from "@cawco/core/artifact-needs";
import { detach } from "@cawco/core/detach";
import type { DamagedHubRecord } from "@cawco/core/protocol";
import type { MovedLogin } from "../accounts/model.svelte";
import { connect } from "../connect/installs.svelte";
import { notices } from "../notices.svelte";
import type { Notice } from "../updates/model";
import { actOnUpdate, dismissUpdate } from "../updates/update-notice.svelte";
import { cawNotices } from "./caw-notices.svelte";
import { home, type NeedsEntry } from "./home-state.svelte";

export interface CawFeed {
  /** Notice ids acknowledged: gone here at once, and everywhere once the hub has them. */
  acknowledge: (ids: string[]) => void;
  actOnUpdate: (notice: Notice, action: NonNullable<Notice["action"]>) => void;
  /** Each artifact's notice nobody has acknowledged (core artifact-needs.ts). */
  readonly artifactNotices: ArtifactNeedNotice[];
  /** Live and read: the empty block may draw his face. */
  readonly connected: boolean;
  dismissUpdate: (notice: Notice) => void;
  /** The hub is live: a row that is not can't be answered (NeedsCard `stale`). */
  readonly live: boolean;
  readonly moved: MovedLogin[];
  readonly needs: NeedsEntry[];
  /** The hub's notices record is damaged: notices are off until Reset. */
  readonly noticesDamaged: DamagedHubRecord | null;
  readonly rebalanced: RebalanceNotice[];
  /** Reset: the hub writes a fresh notices record, and notices come back on. */
  resetNotices: () => Promise<void>;
  readonly updated: Notice | null;
}

/** Machines Add machine brought in, until their outcome is acknowledged (connect/). */
export const joinedInstalls = () =>
  connect.installs.filter((one) => one.state === "joined");

/** The notices standing in `feed`: the update, each moved login and rebalance, each machine joined, each artifact's, or the damaged record. */
export const noticeCountOf = (feed: CawFeed): number =>
  (feed.updated ? 1 : 0) +
  feed.moved.length +
  feed.rebalanced.length +
  joinedInstalls().length +
  feed.artifactNotices.length +
  (feed.noticesDamaged ? 1 : 0);

export const liveFeed: CawFeed = {
  get live() {
    return home.live;
  },
  get connected() {
    return home.status === "connected";
  },
  get needs() {
    return home.needs;
  },
  get updated() {
    return cawNotices.updated;
  },
  get moved() {
    return cawNotices.moved;
  },
  get rebalanced() {
    return cawNotices.rebalanced;
  },
  get artifactNotices() {
    return cawNotices.artifacts;
  },
  get noticesDamaged() {
    return notices.damaged;
  },
  resetNotices: () => notices.reset(),
  acknowledge(ids) {
    detach(notices.acknowledge(ids), "acknowledge");
  },
  dismissUpdate,
  actOnUpdate,
};
