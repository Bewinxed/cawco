/**
 * The stream relay's journey: whole in the hub's greeting with this page's
 * domain, then kept by each `stream_relay.journey` frame, and moved by the
 * person's acts on it.
 */

import type {
  RelayAct,
  RelayJourneyView,
  RelayProofReport,
  RelayTry,
} from "@cawco/core/stream-relay";
import { hub } from "#lib/platform/hub.js";
import { hubData, refusedOrUnreached } from "#lib/platform/hub-read.js";
import type { FrameOf } from "../hub/frames";
import { servedNeeds } from "../served-needs";

const relayState = $state<{
  /**
   * The stream relay's journey (the hub's greeting, then each
   * `stream_relay.journey` frame): Needs you shows its row while it asks,
   * Settings › Browsers its card or its summary; undefined until the
   * greeting.
   */
  relayJourney: RelayJourneyView | undefined;

  /** The domain this page reached CawCo through, as the hub saw it (null by IP, the tailnet, a name of the hub's). */
  relayDomain: string | null;

  /** It went live and was proven from outside while this page stood: the row ticks until the next open. */
  relayTicked: boolean;
}>({
  relayJourney: undefined,
  relayDomain: null,
  relayTicked: false,
});

/** The journey as the hub has it now (none older than the one held), and whether it ticked while this page stood (asking, then done). */
function keepRelayJourney(journey: RelayJourneyView): void {
  const before = relayState.relayJourney;
  if (before && journey.revision < before.revision) {
    return;
  }
  relayState.relayJourney = journey;
  if (before?.asks && !journey.asks && journey.done) {
    relayState.relayTicked = true;
  }
}

/** A `stream_relay.journey` frame: the greeting's names this page's domain too. */
export function takeRelayJourney(frame: FrameOf<"stream_relay.journey">): void {
  if (frame.domain !== undefined) {
    relayState.relayDomain = frame.domain;
  }
  keepRelayJourney(frame.journey);
}

/** The stream relay's journey as the hub has it now, with this page's domain; a failed read throws its words. */
export async function readRelayJourney(): Promise<void> {
  const read = await hubData(hub.api["stream-relay"].get(), refusedOrUnreached);
  relayState.relayDomain = read.domain;
  keepRelayJourney(read.journey);
}

/** One act on the stream relay's journey: the hub's answer kept, its refusal thrown in its words. */
export async function actOnRelay(act: RelayAct): Promise<void> {
  const answered = await hubData(
    hub.api["stream-relay"].act.post(act),
    refusedOrUnreached
  );
  relayState.relayDomain = answered.domain;
  keepRelayJourney(answered.journey);
}

/** What this screen's proof found, told to the hub, and its answer kept. */
export async function reportRelayProof(
  report: RelayProofReport
): Promise<void> {
  const answered = await hubData(
    hub.api["stream-relay"].proof.post(report),
    refusedOrUnreached
  );
  keepRelayJourney(answered.journey);
}

/** A 60 s credential for this screen's proof of the relay. */
export function relayTry(): Promise<RelayTry> {
  return hubData(hub.api["stream-relay"].try.get(), refusedOrUnreached);
}

/** The stream relay's journey, the domain this page came through, and whether it just went live. */
export const relayStore = {
  /** The stream relay's journey, as the hub has it; as the first paint's read had it until then (served-needs.ts). */
  get relayJourney(): RelayJourneyView | undefined {
    return relayState.relayJourney ?? servedNeeds()?.relay.journey;
  },
  /** The domain this page reached CawCo through, as the hub saw it; null by IP, the tailnet or a name of the hub's. */
  get relayDomain(): string | null {
    return relayState.relayDomain;
  },
  /** The relay went live and was proven from outside while this page stood: its row ticks. */
  get relayTicked(): boolean {
    return relayState.relayTicked;
  },
};
