/**
 * WHAT WAITS FOR A MACHINE THAT IS AWAY, HOWEVER LONG: what nobody is left to
 * send again. A send's sender that hears it did not go decides what to do;
 * where nobody hears, or who does can't act, the hub keeps it until the
 * machine is back (sends.ts `deliverToSession`, `failOwedAway`).
 *
 * - The person's own words and acts (core `byPerson`): always. They wrote
 *   them once, and may have closed the page since.
 * - A delegate's report (`origin.report`): always. The hub made it as the
 *   work ended, and its delegate never knows whether it went.
 * - Another session's hand-off: only when its writer can't send it again,
 *   being gone, over, done with its work item, or on a machine that is away
 *   itself. One that can is told in the call, or by a note.
 * - A delegate's ask (`origin.ask`): never. It becomes the person's instead
 *   (ask-routing.ts `asksOfAway`), who can answer it now.
 * - The hub's own words: as nobody reads their failure. They keep the end
 *   they have (owed-ends.ts). A word that means nothing later (`warm`: a
 *   keep-alive, a rule's reply) never waits, nor does a compaction's own
 *   step, whose failure ends that compaction. One the trigger router gives a
 *   session is refused as it is asked, since the router gives it to another
 *   (triggers.ts); once taken, the router has let go of it, so it waits.
 */
import { byPerson } from "@cawco/core/harness";
import { COMPACTION_ORIGIN } from "@cawco/core/harness/kinds";
import type { NeutralOrigin } from "@cawco/core/session-messages";
import { hubWordOf, ROUTINE_ORIGIN } from "./hub-words";
import { PROJECT_ORIGIN } from "./trigger-event";

/** Whether the trigger router sends under `name`: refused, it gives the word to another session. */
const routed = (name: string): boolean =>
  name === PROJECT_ORIGIN || name.startsWith(ROUTINE_ORIGIN);

export const waitsAway = (
  origin: NeutralOrigin,
  {
    kept,
    writerActs,
  }: {
    /** The hub keeps it already, and its sender has gone on; false as it is sent. */
    kept: boolean;
    /** Whether session `id` can still send its words again. */
    writerActs: (id: string | undefined) => boolean;
  }
): boolean => {
  if (byPerson(origin)) {
    return true;
  }
  if (origin.kind === "peer") {
    return (
      origin.ask === undefined &&
      (origin.report !== undefined || !writerActs(origin.fromSession))
    );
  }
  const name = origin.kind === "system" ? (origin.name ?? "") : undefined;
  return (
    name !== undefined &&
    name !== COMPACTION_ORIGIN &&
    hubWordOf(origin).kind !== "warm" &&
    (kept || !routed(name))
  );
};
