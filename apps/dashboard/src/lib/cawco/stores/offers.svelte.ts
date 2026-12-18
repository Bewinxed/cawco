/**
 * The offers a session's conversation carries: "make this a project" (read
 * on connect, then kept by `project_offer` frames), with the project an offer
 * answered here joined; and the answers to the hub's offers Needs you lists
 * (a project's design system, an undeclared LFS server put away).
 */
import type {
  ProjectOfferAccepted,
  ProjectOfferSummary,
} from "@cawco/core/frames";
import type { DesignOfferState } from "@cawco/core/project-conversation";
import { offerWords } from "@cawco/core/words/offers";
import { hub } from "#lib/platform/hub.js";
import {
  hubData,
  hubDone,
  hubRefusal,
  type Refused,
  refusedOrUnreached,
} from "#lib/platform/hub-read.js";
import { heardFrame, heardSince, readLeaves } from "../heard";
import type { FrameOf } from "../hub/frames";
import { rereadHub } from "../hub/socket.svelte";

const offersState = $state<{
  /** The hub's greeting has landed: what is offered is known here. */
  read: boolean;
  /**
   * "Make this a project" offers standing on plain sessions, by session id:
   * whole in the hub's greeting, then kept by `project_offer` frames.
   */
  projectOffers: Record<string, ProjectOfferSummary>;

  /**
   * An offer this tab answered by joining a project that already was: the
   * card stays where the offer stood, saying what it joined, until put away.
   */
  projectJoins: Record<string, ProjectOfferAccepted>;
}>({
  read: false,
  projectOffers: {},
  projectJoins: {},
});

/** One session's standing offer moved: its offer, or none once it was answered. */
export function takeProjectOffer(frame: FrameOf<"project_offer">): void {
  heardFrame(`project_offer:${frame.instanceId}`);
  if (frame.offer) {
    offersState.projectOffers[frame.instanceId] = frame.offer;
  } else {
    delete offersState.projectOffers[frame.instanceId];
  }
}

/** Every standing offer, whole, in the hub's greeting as the socket opens. */
export function takeProjectOffers(frame: FrameOf<"project_offers">): void {
  offersState.read = true;
  offersState.projectOffers = Object.fromEntries(
    frame.offers.map((offer) => [offer.instanceId, offer] as const)
  );
}

/**
 * Answers a session's offer. "Create project" makes (or joins, by remote) the
 * project from the session's folder and moves the session and its delegates
 * into it; "Not now" is recorded, and the session is never offered again.
 */
export async function answerProjectOffer(
  instanceId: string,
  answer: "accept" | "dismiss"
): Promise<ProjectOfferAccepted | null> {
  const mark = readLeaves();
  const offer = hub.api["project-offers"]({ instanceId });
  const refusal = (refused: Refused) =>
    hubRefusal(refused, offerWords.nothingChangedThen);
  const offerGone = () => {
    if (!heardSince(`project_offer:${instanceId}`, mark)) {
      delete offersState.projectOffers[instanceId];
    }
  };
  if (answer === "dismiss") {
    await hubDone(offer.dismiss.post(), refusal);
    offerGone();
    return null;
  }
  const accepted = await hubData(offer.accept.post(), refusal);
  if (!accepted.conversation) {
    // In the same change as the offer leaving: its card turns, never blinks.
    offersState.projectJoins[instanceId] = accepted;
  }
  offerGone();
  await rereadHub();
  return accepted;
}

/** Puts away the card that said what an offer joined. */
export function dismissProjectJoin(instanceId: string): void {
  delete offersState.projectJoins[instanceId];
}

/** Answers it: Build files the task, Not now records it; the offer as it stands after. */
export const answerDesignOffer = (
  projectId: string,
  answer: "build" | "dismiss"
): Promise<DesignOfferState> =>
  hubData(
    answer === "build"
      ? hub.api.projects({ id: projectId })["design-offer"].build.post()
      : hub.api.projects({ id: projectId })["design-offer"].dismiss.post(),
    refusedOrUnreached
  );

/** Puts an undeclared LFS server's refusal away from Needs you. */
export const dismissLfsRefusal = (projectId: string, endpoint: string) =>
  hubDone(
    hub.api["lfs-refusals"].dismiss.post({ projectId, endpoint }),
    refusedOrUnreached
  );

/** Answers an outsider's held words on an item: Let through routes them as anyone's, Drop puts them away. */
export const answerOutsider = (
  projectId: string,
  itemId: string,
  answer: "accept" | "decline"
) =>
  hubDone(
    hub.api.projects({ id: projectId }).outsiders.answer.post({
      itemId,
      answer,
    }),
    refusedOrUnreached
  );

/** The offers standing on sessions, and the joins answered here. */
export const offersStore = {
  /** The "make this a project" offer standing on a session, if one does. */
  /**
   * The offer standing on session `instanceId`, if one does: the page's
   * server load's (`served`) until the hub's greeting lands, so its card
   * stands on the composer from the first build.
   */
  projectOfferOf: (
    instanceId: string,
    served?: ProjectOfferSummary | null
  ): ProjectOfferSummary | undefined =>
    offersState.projectOffers[instanceId] ??
    (offersState.read ? undefined : (served ?? undefined)),
  /** The project an offer on this session joined, while its card stands. */
  projectJoinOf: (instanceId: string): ProjectOfferAccepted | undefined =>
    offersState.projectJoins[instanceId],
};
