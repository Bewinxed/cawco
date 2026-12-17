/**
 * What a page asks of the hub beside its doc's socket, in the hub's words
 * where it refuses: the person's Send, a mark's pictures, Tune's trace.
 */

import type { MarkPictures } from "@cawco/core/comments/model";
import { problemDetail, refusalWords } from "@cawco/core/hub-refusal";
import {
  TUNE_TRACE_ACTION,
  type TuneAsk,
  type TuneTraced,
  tuneTracedOf,
} from "@cawco/core/stage-tune";
import { commentWords } from "@cawco/core/words/comments";
import { pageWritesWords } from "@cawco/core/words/page-writes";
import { artifact } from "./artifact";
import { NO_ARTIFACT } from "./bridge";
import { SEND_HOLD_MS } from "./doc-wire";
import { NOT_PRESSED, witness } from "./witness";

/**
 * The person sends (`cawco.send`): the session hears it has new
 * responses to read, `text` kept with them, through the listener's send
 * beside the doc's socket, with the control the page says was pressed
 * (core `SEND_CONTROLS`; the hub's journal names it). Only a press of the
 * person's on a Send sends (witness.ts): the worker posts it, with the
 * page's write key and what the doc holds that the hub isn't known to
 * ({@link artifact.writes}), which the hub applies before it reads the
 * picks, so what the page shows is what is sent.
 *
 * The press is held for the hub, never failed on a link that is
 * reopening (doc-worker.ts `send`); only a hub not back within its hold
 * fails it, saying so; the picks stay on the page and reach the hub by
 * its doc. The hub's own refusal is said in its words.
 */
export const sendState = async (
  text: string,
  control?: string
): Promise<void> => {
  if (!artifact.hubPath()) {
    throw new Error(NO_ARTIFACT);
  }
  // Read here first, as it is asked: the worker asks it again of its own.
  if (!witness.sends()) {
    throw new Error(NOT_PRESSED);
  }
  const outcome = await artifact.sending(
    text,
    typeof control === "string" ? control : null
  );
  switch (outcome.kind) {
    case "sent":
      return;
    case "held":
      throw new Error(commentWords.sendHeld(SEND_HOLD_MS / 1000));
    case "answered": {
      const said = refusalWords(outcome.body, outcome.status);
      // The person pressed it, on a key the hub takes no more.
      throw new Error(
        said === pageWritesWords.unkeyedSend
          ? pageWritesWords.notSentHere
          : said
      );
    }
    case "refused":
      throw new Error(
        outcome.why === "unpressed" ? NOT_PRESSED : pageWritesWords.notSentHere
      );
    default:
      throw new Error(NOT_PRESSED);
  }
};

/**
 * This page's pictures of the person's marks it holds unheard, to the hub
 * beside the doc's socket, which holds them for the delivery that carries
 * those marks; nothing when this page joined no doc.
 */
export const postMarkPictures = async (body: MarkPictures): Promise<void> => {
  const hub = artifact.hubPath();
  if (!hub) {
    return;
  }
  const response = await fetch(`${hub}/pictures`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(refusalWords(await response.text(), response.status));
  }
};

/** A trace the stage or the hub refused, its message theirs: a reason that names its own place, never a failure to read. */
export class TraceRefused extends Error {}

/**
 * Tune's trace of a clicked element (core stage-tune.ts `TuneAsk`), asked
 * of the hub beside the doc's socket, which asks the stage of the
 * workspace this page is served from. Throws the hub's words when it
 * can't answer; null where this page joined no doc.
 */
export const traceTuned = async (ask: TuneAsk): Promise<TuneTraced | null> => {
  const hub = artifact.hubPath();
  if (!hub) {
    return null;
  }
  const response = await fetch(`${hub}${TUNE_TRACE_ACTION}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(ask),
  });
  if (!response.ok) {
    const body = await response.text();
    const refused = problemDetail(body);
    throw refused === null
      ? new Error(refusalWords(body, response.status))
      : new TraceRefused(refused);
  }
  const traced = tuneTracedOf(await response.json());
  if (!traced) {
    throw new Error(
      "The stage answered a trace in a shape the page doesn't read."
    );
  }
  return traced;
};
