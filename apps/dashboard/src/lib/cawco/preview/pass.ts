import { Backoff, type BackoffPolicy } from "@cawco/core/backoff";
import { hostModeDomain, previewEnterUrl } from "@cawco/core/preview/routes";
import { previewWords } from "@cawco/core/words/preview";
import { hub } from "#lib/platform/hub.js";
import { hubAsk, hubRefusal, unreachedAnswer } from "#lib/platform/hub-read.js";
import { heldFetch } from "#lib/platform/leaving.js";

/**
 * The browser's way into a preview origin (hub preview-access.ts). A frame
 * loads its preview's address at once, with whatever pass the browser holds
 * (it stands 30 days): nothing is asked of the hub before it. Only a frame
 * the origin turns away (`cawco:locked`: no pass yet, or one that ran out or
 * was revoked) asks the hub for a ticket, its one answer, and makes one
 * navigation: the entry, which sets the pass and sends it on to the place it
 * was loading ({@link entryTo}).
 */

/**
 * Whether `origin` is an origin's own port: the dashboard's own host (core
 * `previewRoute` puts a port on the host the dashboard was reached at),
 * where host mode's names stand on names of their own.
 */
const byPort = (origin: string): boolean =>
  new URL(origin).hostname === location.hostname;

/** Why a frame of `origin` was turned away twice, in the dashboard's words. */
export const turnedAwayWords = (origin: string): string =>
  byPort(origin)
    ? previewWords.portPassTurnedAway(new URL(origin).hostname)
    : previewWords.passTurnedAway(
        hostModeDomain(origin),
        location.protocol === "https:"
      );

/** A hub that didn't answer, as while it restarts, asked again for a ticket: the frame waits at the lock meanwhile, and past this it says why. Our calls. */
const AWAY_ASKS: BackoffPolicy = {
  firstMs: 500,
  mostMs: 4000,
  giveUp: { afterMs: 60_000 },
};

/** A ticket from the hub, or why it gave none. */
async function ticket(
  away = new Backoff(AWAY_ASKS)
): Promise<{ ticket: string } | { refused: string }> {
  const answer = await hubAsk(hub.api["preview-ticket"].post()).catch(
    () => null
  );
  if (answer?.ok) {
    return { ticket: answer.value.ticket };
  }
  if (!answer || unreachedAnswer(answer.refused.response)) {
    const step = away.failed();
    if (step.kind === "wait") {
      await new Promise((resolve) => setTimeout(resolve, step.ms));
      return ticket(away);
    }
  }
  return {
    refused: answer
      ? hubRefusal(answer.refused).message
      : previewWords.passNoReason,
  };
}

/**
 * Where a frame `origin` turned away goes next, so it lands at `place` (a
 * path on that origin) with the browser's pass: the entry, which spends a
 * ticket the hub gives now and sends the frame on to `place`. One
 * navigation of the frame; or the hub's words for why it gave no ticket.
 */
export async function entryTo(
  origin: string,
  place: string
): Promise<{ url: string } | { refused: string }> {
  const given = await ticket();
  return "refused" in given
    ? given
    : { url: previewEnterUrl(origin, given.ticket, place) };
}

/**
 * Enters `origin`'s previews beside any frame: the browser fetches the
 * entry, whose answer is opaque to this page and whose pass is the browser's
 * to keep. For what holds no frame to send through it (a page's own doc
 * socket the lock refused since its pass ran out), and for a page that takes
 * answers, which then loads again at another address: a frame a page stood in
 * is sent to none that brings a key (core page-writes.ts), and a page that
 * says it was turned away and wasn't costs the person no answer. Null once it
 * landed, else why not.
 */
export async function enterBeside(origin: string): Promise<string | null> {
  const given = await ticket();
  if ("refused" in given) {
    return given.refused;
  }
  return heldFetch(previewEnterUrl(origin, given.ticket), {
    mode: "no-cors",
    credentials: "include",
    cache: "no-store",
  }).then(
    () => null,
    () => previewWords.passNoAnswer(new URL(origin).host)
  );
}
