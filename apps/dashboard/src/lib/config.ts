/**
 * Dashboard configuration
 */

/**
 * The hub socket's reconnects (core backoff.ts): from 1 s, doubling to 30 s.
 * It never gives up (hub/socket.svelte.ts `scheduleReconnect`).
 */
export const WS_RECONNECTS = {
  firstMs: 1000,
  mostMs: 30_000,
  giveUp: {
    never:
      "a dashboard is a window left open: the hub comes back, and a page that stopped trying shows stale rows until reloaded",
  },
} as const;

/**
 * How long a socket the page found open when it came back has to answer
 * the heartbeat asked then (hub/socket.svelte.ts `proveOpen`) before it is
 * replaced: the heartbeat's own 10 s deadline, counted from the resume, was
 * what a page coming back to a connection the phone let go read stale rows
 * for. The hub answers a heartbeat at once, in its outbox's urgent lane; a
 * socket replaced that was alive costs a reconnect and says nothing.
 */
// @limit measured: the hub's answer to a woken page's heartbeat came 40–43 ms after the page was shown on the scratch stack at 4× CPU, its dispatch included (resume probe, 2026-12-12); 1.5 s holds a tailnet round trip through a relay many times over
export const WAKE_PROOF_MS = 1500;

/**
 * Blocks per older transcript page, read one page at a time as the reader
 * nears the first rows on screen. The newest page is the hub's own size
 * (`TRANSCRIPT_PAGE`, @cawco/core): small, so a tab paints from its first read.
 */
export const TRANSCRIPT_OLDER_PAGE = 250;

/**
 * Blocks in the newest page a cold load of `/session/<id>` is served with:
 * a first screen, which the server paints and the store takes as its newest
 * read (`keepServedPage`); the older pages are read as the reader nears the
 * first rows, as after any read. The hub's own size (60) carried the
 * owner's longest session as 854 KB of HTML, nearly all of it tool output
 * the closed rows never draw. Sized to fill the transcript of a 1440×900
 * desk (743px of rows over its foot) even when every block is a one-line
 * tool call (26px: 32 of them stand 832px); the scale fleet's long session,
 * its tail mixed, drew 40 blocks 2564px tall in that 856px area (probe-kit
 * live-perf, its nav leg's `rowsAbovePx`).
 */
export const FIRST_SCREEN_PAGE = 32;

/**
 * How long a cold load of `/session/<id>` waits for its first screen
 * (+page.server.ts `readPane`): the hub's own line between a transcript read
 * and a slow one (hub transcripts.ts `SLOW_LOAD_MS`, history.ts
 * `SLOW_HISTORY_MS`). A read past it is let go here: the server sends the
 * page with no rows, and the pane reads its transcript once the page runs,
 * joining the read the hub still holds (transcripts.ts `load`). A machine
 * that is away is answered at once and never waits it out.
 */
export const FIRST_SCREEN_WAIT_MS = 1000;
