/**
 * What waits on the person, as the (app) layout's server load read it for
 * the first paint ((app)/+layout.server.ts `readNeeds`): the parked asks and
 * Needs you's artifacts (`/api/pending`), the tasks waiting by themselves
 * (`/api/needs-rows`), the shell's needs the hub's greeting carries
 * (approved actions, fleet watch's notices, the offers, HTTPS on the
 * tailnet name, the stream relay's journey), and the pairings and machines
 * waiting to be let in. Read once for every address
 * the page can open on, so Caw's count and Needs you stand from the first
 * frame wherever the page lands, never drawn in once the socket is up.
 *
 * Each store draws from it until it has the hub's own word (its frame, or
 * its own read), as the board draws from the served board
 * (stores/board.svelte.ts `servedBoard`). All of it or none: a part the hub
 * would not give leaves each store to its own reads, as before.
 */
import type { ApprovedActionView } from "@cawco/core/actions";
import type { ArtifactNeedsFrame } from "@cawco/core/artifact-needs";
import type { FleetWatchNotice } from "@cawco/core/fleet-watch";
import type { ParkedAsk } from "@cawco/core/frames";
import type { PairingRequest, WaitingMachine } from "@cawco/core/hub-auth";
import type { NeedsRow } from "@cawco/core/needs-rows";
import type { WaitingOffer } from "@cawco/core/project-conversation";
import type { Envelope } from "@cawco/core/protocol";
import type { RelayAnswer } from "@cawco/core/stream-relay";
import type { TailnetHttps } from "@cawco/core/tailnet-https";
import { page } from "$app/state";

export interface ServedNeeds {
  actions: ApprovedActionView[];
  /** The machines waiting to be admitted (`/api/machines/waiting`). */
  admissions: WaitingMachine[];
  offers: WaitingOffer[];
  /** The pairings other devices ask for (`/api/pair/requests`). */
  pairings: PairingRequest[];
  /** `/api/pending`: each parked ask, and Needs you's artifacts as one `artifact.needs` frame. */
  pending: (ParkedAsk | Envelope<ArtifactNeedsFrame>)[];
  relay: RelayAnswer;
  rows: NeedsRow[];
  tailnet: TailnetHttps;
  watchNotices: FleetWatchNotice[];
}

/** The needs the server read for this page's first paint; none where it read none. */
export function servedNeeds(): ServedNeeds | null {
  return page.data.needs ?? null;
}

/** The parked asks among `/api/pending`'s envelopes. */
export const parkedAsks = (pending: ServedNeeds["pending"]): ParkedAsk[] =>
  pending.flatMap((one) =>
    one.payload.kind === "permission_request" ? [one as ParkedAsk] : []
  );

/** Needs you's artifacts among `/api/pending`'s envelopes. */
export const artifactNeedsOf = (
  pending: ServedNeeds["pending"]
): ArtifactNeedsFrame | null => {
  for (const one of pending) {
    if (one.payload.kind === "artifact.needs") {
      return one.payload;
    }
  }
  return null;
};
