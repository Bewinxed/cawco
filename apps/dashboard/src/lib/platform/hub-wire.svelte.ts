/**
 * What this page knows of its hub's wire (core `WIRE_PROTOCOL`), and what an
 * answer's own word on it (`HUB_WIRE_HEADER`) says against that: whether the
 * hub gave the answer, and whether this page may read its data.
 *
 * Data of a hub on a newer wire is refused only once the page can be updated
 * (served-build.svelte.ts offers the build). An installed dashboard can stand
 * behind its hub with no build to load: an update whose restart failed
 * between the two, until its trial rolls it back, or a dashboard served on
 * another machine than its hub's. The page reads on there, and a body it
 * can't use is said in words (hub-read.ts `failureWords`).
 *
 * Learnt from the board the hub sends as each socket opens (hub/
 * socket.svelte.ts), which names it on every version, and from the answers
 * themselves. A hub from before answers said it is known by the socket's word
 * alone, and until either has spoken an answer without it is taken as it
 * always was. The browser's: a server render reads the hub it stands beside.
 */

import {
  HUB_WIRE_HEADER,
  WIRE_PROTOCOL,
  WIRE_SAID_SINCE,
} from "@cawco/core/stream";
import { browser } from "$app/env";
import { newerBuild } from "./served-build.svelte";

let known = $state<number | null>(null);

const saidOn = (response: Response): number | null => {
  const said = response.headers.get(HUB_WIRE_HEADER);
  return said === null ? null : Number(said);
};

export const hubWire = {
  /** Whether the hub runs another version than this page was built for. */
  differs: (): boolean => known !== null && known !== WIRE_PROTOCOL,
  /** Whether the hub gave `response`; false for one without its word, of a hub known to say it. */
  gave(response: Response): boolean {
    const said = saidOn(response);
    if (browser && said !== null) {
      known = said;
    }
    return said !== null || known === null || known < WIRE_SAID_SINCE;
  },
  /**
   * Whether the hub's own word is on `response`. Sterner than {@link gave},
   * which takes an answer without it on trust until the hub has been heard:
   * for a refusal in a page's first second, which a proxy in front of a hub
   * still starting gives too, and which asking again settles.
   */
  signed: (response: Response): boolean => saidOn(response) !== null,
  /** The hub's own word on its wire, as its socket opened. */
  hear(wire: number): void {
    known = wire;
  },
  /** Whether `response` is data newer than this page reads, and its update is there to press. */
  outOfDate: (response: Response): boolean =>
    newerBuild() !== null && (saidOn(response) ?? 0) > WIRE_PROTOCOL,
  /**
   * Whether the hub's data is refused to this page from here on
   * ({@link outOfDate}): asking for it again can't help, and Update now does
   * (ui/try-again). Never while the page only waits for its new build, which
   * reads on.
   */
  mustUpdate: (): boolean =>
    newerBuild() !== null && known !== null && known > WIRE_PROTOCOL,
};
