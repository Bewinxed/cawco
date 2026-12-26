/**
 * A CONVERSATION'S CONNECTION, SAID BY A WAVE OVER IT.
 *
 * The hub's connection (dropped, restarting for an update, back) and the
 * conversation's machine (reconnecting, offline) are one state a
 * conversation is in (`paneSaid`). The owner, 2026-12-04: "It is
 * unacceptable for a disconnection or reconnection notice to obscure or
 * shift the layout"; 2026-12-06: "something like distortion waves … where it
 * makes stuff below it a bit grayscale saying 'connection lost,
 * reconnecting' … or the wave from the bottom below composer".
 *
 * While the conversation cannot reach its agent (`lost`), a distortion wave
 * rises from under the composer and leaves the latest turns grey and dimmed
 * (ConnectionWave.svelte), the composer grows a row of its own that says
 * the state beside the dot grid's connecting glyph, and the composer's hint
 * says what is sent waits; the hub back plays the wave out again.
 *
 * The same row says rows that could not be caught up, with the way to try
 * again, and no wave: the agent hears what is sent. So a hub back from its
 * update whose read fails is one row changing its words, and moves nothing.
 *
 * Every screen says a dropped hub once. Where a conversation's tab is in
 * front, the hub's drop, its retries, its update, its return and a page too
 * old for it are the wave's and the composer's row's, and the connection band under the bar
 * (HubBand.svelte) stays silent for them; on every other screen (Home, a
 * task, a decision page, settings) the band says them. The band alone says
 * a hub this page has never reached, on every screen.
 */
import { detach } from "@cawco/core/detach";
import { commonWords } from "@cawco/core/words/common";
import { paneSaidWords } from "@cawco/core/words/pane-said";
import { shellWords } from "@cawco/core/words/shell";
import { createSubscriber } from "svelte/reactivity";
import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
import { dur } from "#lib/platform/motion/curves.svelte.js";
import { updateNow } from "#lib/platform/reload.svelte.js";
import { newerBuild } from "#lib/platform/served-build.svelte.js";
import { connectionCount, connectionStore } from "./hub/socket.svelte";
import { machineGone, machineName } from "./stores/board.svelte";
import type { ReadFault, SessionState } from "./stores/sessions.svelte";
import { readTranscript, waitsForHub } from "./stores/transcript-reads.svelte";

/** What a conversation says of its connection, and its glyph. */
export interface PaneSaid {
  /** What the person can do about it, in the row; null where it ends by itself. */
  act: { label: string; press: () => void } | null;
  /** The conversation cannot reach its agent now: what is sent waits. */
  lost: boolean;
  /** The glyph beside them (LiveDot), the words carrying its meaning. */
  status: GlyphStatus;
  /** What is sent now is kept and goes by itself once the way is back: the field's hint says so. A machine offline keeps nothing: a send to it is refused on its row. */
  waits: boolean;
  /** The words, a few: they stand in one line. */
  words: string;
}

/**
 * The hub answered after it was down: `updated` names whether the outage
 * was an announced update. Stands for --duration-loop, as the band's "back"
 * did, then the title (or the hint) is the reader's again.
 */
let backUpdated = $state(false);
let backShown = $state(false);
let wasDown: { updated: boolean } | null = null;
let backTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * The hub is down as a conversation says it: an attempt to reach it failed,
 * or it is still out of reach at the outage's deadline. A connection lost
 * (a socket the hub answered on, ended: hub/socket.svelte.ts `socketClosed`)
 * failed nothing: the page reaches the hub again behind it, and only a hub
 * still away by the deadline is said lost. A page that never had the hub lost
 * nothing: the connection band says where it looks for it (HubBand.svelte).
 */
const hubDown = (): boolean =>
  connectionStore.status !== "connected" &&
  connectionCount() > 0 &&
  (connectionStore.connectFailed || connectionStore.hub === "unreachable");

/** The hub as a conversation says it while it is away: down, updating, or gone on to a version this page is too old for. */
function hubSaid(): PaneSaid | null {
  const { restart } = connectionStore;
  if (restart) {
    return {
      act: null,
      words: paneSaidWords.updating,
      status: "loading",
      lost: true,
      waits: true,
    };
  }
  if (hubDown()) {
    return {
      act: null,
      words: paneSaidWords.reconnecting,
      status: "connecting",
      lost: true,
      waits: true,
    };
  }
  // Nothing of the conversation moves on such a page, and nothing goes on its socket (hub/socket.svelte.ts `sendToHub`): a message waits, and a stop or an answer goes as a request (stores/commands.svelte.ts `wayOf`).
  if (connectionStore.olderWire) {
    const due = newerBuild() !== null;
    return {
      act: due ? { label: shellWords.updateNow, press: updateNow } : null,
      words: due ? paneSaidWords.outOfDate : paneSaidWords.newVersion,
      status: due ? "away" : "loading",
      lost: true,
      waits: true,
    };
  }
  return null;
}

/**
 * Why the rows a conversation holds are not caught up: its last read again
 * failed, or the read before them did (rows that came after it: the person's
 * own send, its record). Null while they are caught up, with no rows (the
 * pane says why in their place), and while the connection says it: a machine
 * away, or a read that waits for the hub.
 */
export function notCaughtUp(
  session: SessionState | null | undefined
): ReadFault | null {
  if (!session?.messages.length) {
    return null;
  }
  const fault = session.behind ?? session.readFault;
  return fault?.reason === "offline" || waitsForHub(fault, session.loading)
    ? null
    : fault;
}

/** The hub just back, said for a beat. */
function hubBack(): PaneSaid | null {
  const connected = connectionStore.status === "connected";
  if (connected && backShown) {
    return {
      act: null,
      words: backUpdated ? paneSaidWords.updated : paneSaidWords.connected,
      status: "done",
      lost: false,
      waits: false,
    };
  }
  return null;
}

/**
 * Keeps `back` as the hub comes and goes, while a conversation reads what is
 * said ({@link paneSaid}): the last one gone, the watch ends with what it
 * noted. Kept for the page's life instead, it held the first conversation
 * it was made under, and its whole screen, after it had gone.
 */
const watchHub = createSubscriber(() => {
  const stop = $effect.root(() => {
    $effect(() => {
      const connected = connectionStore.status === "connected";
      const { restart } = connectionStore;
      const down = hubDown();
      if (!connected && (restart || down)) {
        wasDown = { updated: restart !== null };
        clearTimeout(backTimer);
        backShown = false;
      } else if (connected && wasDown) {
        backUpdated = wasDown.updated;
        wasDown = null;
        backShown = true;
        clearTimeout(backTimer);
        backTimer = setTimeout(() => {
          backShown = false;
        }, dur("--duration-loop"));
      }
    });
  });
  return () => {
    stop();
    clearTimeout(backTimer);
    wasDown = null;
    backShown = false;
  };
});

/**
 * What the conversation says of its connection now: the hub away first (no
 * turn can come while it is), then its machine, by the board's word on it
 * (`machineGone`), then rows that could not be caught up (`notCaughtUp`),
 * then the hub just back. The machine before the hub's
 * return: a hub back from its restart ahead of its machines leaves the
 * conversation as cut off as it was, and "Updated" said over it brought the
 * wave back only to send it out again. Nothing while all is well.
 */
export function paneSaid(session: SessionState | undefined): PaneSaid | null {
  watchHub();
  const hub = hubSaid();
  if (hub) {
    return hub;
  }
  const machineId = session?.machineId ?? "";
  switch (machineGone(machineId)) {
    case "reconnecting":
      return {
        act: null,
        words: paneSaidWords.machineBack(machineName(machineId)),
        status: "connecting",
        lost: true,
        waits: true,
      };
    case "offline":
      return {
        act: null,
        words: paneSaidWords.machineOffline(machineName(machineId)),
        status: "away",
        lost: true,
        waits: false,
      };
    case null:
      return session && notCaughtUp(session)
        ? {
            act: {
              label: commonWords.tryAgain,
              press: () =>
                detach(
                  readTranscript(session.instanceId, "retry"),
                  "readTranscript"
                ),
            },
            words: paneSaidWords.notCaughtUp,
            status: "failed",
            lost: false,
            waits: false,
          }
        : hubBack();
  }
}
