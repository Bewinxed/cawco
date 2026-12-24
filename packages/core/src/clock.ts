/**
 * THE ONE CLOCK THE TIMED STEPS OF AN UPDATE READ THEIR LENGTHS FROM: the
 * trial window a build has to answer in, the hold that confirms it, a failed
 * attempt's retry delay, how long a retiring keeper (or a keeper job no
 * keeper runs from) must sit empty before it goes, how long a drain waits on
 * the work in flight, how far apart the hub sends the starts it kept for a
 * machine while that installed, and how often the agent reads its Claude
 * accounts' sign-ins again. Each is written beside its timer and passed through
 * {@link timerMs}.
 *
 * In this build every length is the one written. The end-to-end test's
 * builds (scripts/build-binary.ts, `stubHarness`) are compiled with
 * scripts/binary/test-clock.ts in this module's place, which runs them at the
 * pace its machines set; no published binary carries that.
 */

/** A timer's length in milliseconds. */
export const timerMs = (ms: number): number => ms;
