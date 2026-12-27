/**
 * How long each of CawCo's services is given to stop, in seconds, as its unit
 * says it (`TimeoutStopSec=`, launchd's `ExitTimeOut`). Said by the unit, never
 * left to the machine: systemd's default is 90 s but the person's to set
 * (`DefaultTimeoutStopSec=`; Omarchy sets 2 s), and launchd's is 20 s, and
 * each kills what has not ended by then. The hub's unit says none: SIGTERM
 * ends it at once (hub lifetime.ts).
 */

/**
 * The session keeper's: its drain gives what it holds a grace inside it
 * (sessiond server.ts `DRAIN_TIMEOUT_MS`). Under a machine's 2 s it was
 * killed with everything it held.
 */
export const KEEPER_STOP_SEC = 90;

/**
 * The agent's. It ends in under a second, but where it is moving a browser
 * into a container: that move undoes itself first, a step under way run to
 * its end (agent browser/browsers.ts `stopBrowsers`).
 */
export const AGENT_STOP_SEC = 90;

/** The dashboard's: twice what it gives the requests it is answering (dashboard serve.ts `DRAIN_MS`). */
export const DASHBOARD_STOP_SEC = 10;

/** The preview server's: its listeners cut what they hold, and its link and its store close. */
export const PREVIEW_STOP_SEC = 10;
