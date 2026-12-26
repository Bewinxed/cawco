/**
 * What waits on the person beside the sessions' asks: approved actions,
 * fleet watch's notices, the hub's offers (a design system, Git LFS, an
 * undeclared LFS server), and the artifacts in Needs you and their notices.
 * Drawn as the server read them for the first paint (served-needs.ts) until
 * the hub's greeting gives each whole, then kept whole by each one's frame.
 */
import type { ApprovedActionView } from "@cawco/core/actions";
import type {
  ArtifactNeed,
  ArtifactNeedNotice,
} from "@cawco/core/artifact-needs";
import type { ChangingQuestion } from "@cawco/core/changing";
import type { FleetWatchNotice } from "@cawco/core/fleet-watch";
import type { WaitingOffer } from "@cawco/core/project-conversation";
import { SvelteSet } from "svelte/reactivity";
import { hub } from "#lib/platform/hub.js";
import { hubAsk, hubDone } from "#lib/platform/hub-read.js";
import type { FrameOf } from "../hub/frames";
import { notices } from "../notices.svelte";
import { artifactNeedsOf, servedNeeds } from "../served-needs";

const needsState = $state<{
  /**
   * How many times a session closed one of its questions to the person
   * since this page connected (`questions.moved` frames): a session's
   * list of what it asked him (waiting/questions.svelte.ts) reads again
   * when it moves, as it does on each `artifact.needs` frame.
   */
  questionsMoved: number;

  /**
   * Approved actions waiting on the operator (proposed, or failed or of
   * unknown outcome until put away): whole in the hub's greeting, then kept
   * whole by `actions` frames.
   */
  actions: ApprovedActionView[];

  /**
   * Fleet watch's needs-you notices (core `FleetWatchNotice`), oldest first:
   * whole in the hub's greeting, then kept whole by the hub's
   * `fleet_watch.notices` frames.
   */
  watchNotices: FleetWatchNotice[];

  /**
   * The hub's offers waiting on the person's answer (core `WaitingOffer`),
   * oldest first: whole in the hub's greeting, then kept whole by the
   * hub's `offers.waiting` frames.
   */
  offers: WaitingOffer[];

  /**
   * The artifacts waiting on the person, and their notices (core
   * artifact-needs.ts): read as the dashboard connects, in `/api/pending`'s
   * `artifact.needs` envelope, then kept whole by the hub's frames.
   */
  artifactNeeds: ArtifactNeed[];
  artifactNotices: ArtifactNeedNotice[];
  /** The questions off the person's list while what they ask about is changed, in the same frame. */
  changing: ChangingQuestion[];

  /**
   * Which of them the hub has given this page (its frame): until then each
   * is drawn as the server read it for the first paint (served-needs.ts).
   */
  heard: {
    actions: boolean;
    watch: boolean;
    offers: boolean;
    artifacts: boolean;
  };
}>({
  questionsMoved: 0,
  actions: [],
  watchNotices: [],
  offers: [],
  artifactNeeds: [],
  artifactNotices: [],
  changing: [],
  heard: { actions: false, watch: false, offers: false, artifacts: false },
});

/** The approved actions waiting on you, whole: in the hub's greeting, then on each change. */
export function takeActions(frame: FrameOf<"actions">): void {
  needsState.actions = frame.actions;
  needsState.heard.actions = true;
}

/** Fleet watch's needs-you notices, whole: in the hub's greeting, then on each change. */
export function takeWatchNotices(frame: FrameOf<"fleet_watch.notices">): void {
  needsState.watchNotices = frame.notices;
  needsState.heard.watch = true;
}

/** The hub's offers waiting on you, whole: in the hub's greeting, then on each change. */
export function takeWaitingOffers(frame: FrameOf<"offers.waiting">): void {
  needsState.offers = frame.offers;
  needsState.heard.offers = true;
}

export function takeArtifactNeeds(frame: FrameOf<"artifact.needs">): void {
  needsState.artifactNeeds = frame.needs;
  needsState.artifactNotices = frame.notices;
  needsState.changing = frame.changing ?? [];
  needsState.heard.artifacts = true;
}

/** Fleet watch's notices dismissed here, before the hub's frame says so. */
const dismissed = new SvelteSet<string>();

/**
 * The person dismissed a fleet watch notice: gone here at once, and
 * everywhere once the hub has it, as a notice's ✕ does
 * (notices.svelte.ts `acknowledge`). A hub that did not take it leaves the
 * notice standing here too.
 */
export async function dismissWatchNotice(id: string): Promise<void> {
  dismissed.add(id);
  const answer = await hubAsk(
    hub.api["fleet-watch"].notices({ id }).delete()
  ).catch(() => null);
  if (!answer?.ok) {
    dismissed.delete(id);
  }
}

/** Each list as drawn: the hub's once it gave it, else the first paint's read. */
const actions = $derived(
  needsState.heard.actions
    ? needsState.actions
    : (servedNeeds()?.actions ?? needsState.actions)
);
const watchNotices = $derived(
  (needsState.heard.watch
    ? needsState.watchNotices
    : (servedNeeds()?.watchNotices ?? needsState.watchNotices)
  ).filter((notice) => !dismissed.has(notice.id))
);
const offers = $derived(
  needsState.heard.offers
    ? needsState.offers
    : (servedNeeds()?.offers ?? needsState.offers)
);
const servedArtifacts = $derived.by(() => {
  const served = servedNeeds();
  return served ? artifactNeedsOf(served.pending) : null;
});
const artifactNeeds = $derived(
  needsState.heard.artifacts
    ? needsState.artifactNeeds
    : (servedArtifacts?.needs ?? needsState.artifactNeeds)
);
const artifactNotices = $derived(
  needsState.heard.artifacts
    ? needsState.artifactNotices
    : (servedArtifacts?.notices ?? needsState.artifactNotices)
);

const changing = $derived(
  needsState.heard.artifacts
    ? needsState.changing
    : (servedArtifacts?.changing ?? needsState.changing)
);

export function takeQuestionsMoved(): void {
  needsState.questionsMoved += 1;
}

/**
 * Your decision on an approved action: approve the exact call shown (named
 * by its arguments' hash, so the hub refuses any other), deny it, or put a
 * failed or unknown one away once you have read it. Nothing is optimistic: the
 * card leaves when the hub's `actions` frame says so. A refusal is thrown in
 * the hub's own sentence.
 */
export async function decideAction(
  action: Pick<ApprovedActionView, "argsHash" | "id">,
  decision: "approve" | "deny" | "checked"
): Promise<void> {
  const act = hub.api.actions({ id: action.id });
  if (decision === "approve") {
    await hubDone(act.approve.post({ argsHash: action.argsHash }));
  } else {
    await hubDone(decision === "deny" ? act.deny.post() : act.checked.post());
  }
}

/** The folder that notice `noticeId` says deletions wait for is gone for good: the hub waits for it no more, and the notice leaves on its frame. A refusal is thrown in the hub's own sentence. */
export const giveUpStore = (noticeId: string): Promise<unknown> =>
  hubDone(hub.api["fleet-watch"].notices({ id: noticeId })["give-up"].post());

/** The repository that notice `noticeId` asks about is still the person's project: its machine trusts it, and the notice leaves on its frame. A refusal is thrown in the hub's own sentence. */
export const trustOrigin = (noticeId: string): Promise<unknown> =>
  hubDone(
    hub.api["fleet-watch"].notices({ id: noticeId })["trust-origin"].post()
  );

/**
 * Needs you's artifacts as this page lists them: the hub's, less the ones
 * put away with Not now (the hub's `parked`, and here at once its
 * acknowledged id, before the hub's frame says so).
 */
const artifactNeedsOpen = $derived(
  artifactNeeds.filter(
    (need) => !(need.parked || notices.seen.has(need.notNow))
  )
);

/** What waits on the person beside the asks: actions, fleet watch's notices, artifacts. */
export const needsStore = {
  /** Approved actions waiting on you: proposed, or failed or unknown until put away. */
  get actions(): ApprovedActionView[] {
    return actions;
  },
  /** Fleet watch's needs-you notices, oldest first. */
  get watchNotices(): FleetWatchNotice[] {
    return watchNotices;
  },
  /** The hub's offers waiting on your answer, oldest first. */
  get offers(): WaitingOffer[] {
    return offers;
  },
  /** The artifacts waiting on the person, longest wait first. */
  get artifactNeeds(): ArtifactNeed[] {
    return artifactNeeds;
  },
  /** Needs you's artifacts, less the ones put away with Not now: what Needs you lists, and a session's mark reads. */
  get artifactNeedsOpen(): ArtifactNeed[] {
    return artifactNeedsOpen;
  },
  /** The questions off the person's list while what they ask about is changed (stores/changing.svelte.ts). */
  get changing(): ChangingQuestion[] {
    return changing;
  },
  /** The artifacts' notices, newest first. */
  get artifactNotices(): ArtifactNeedNotice[] {
    return artifactNotices;
  },
  /**
   * What says a session's questions to the person may have moved: Needs
   * you's artifacts (`artifact.needs`, an answer, a new ask, a session
   * ending) and the count of `questions.moved` frames (a take or a
   * withdrawal). An effect that calls it runs again on each.
   */
  questionsMoved: (): readonly [ArtifactNeed[], number] => [
    artifactNeeds,
    needsState.questionsMoved,
  ],
};
