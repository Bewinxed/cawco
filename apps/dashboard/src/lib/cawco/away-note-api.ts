/**
 * The note standing over a session's composer (hub away-notes.ts), put
 * away. Throws the hub's refusal in its words.
 */
import type { AwayNote } from "@cawco/core/away-note";
import { hub } from "#lib/platform/hub.js";
import { hubDone } from "#lib/platform/hub-read.js";

/** Puts away `note`, as it stood over its session's composer: one written since stands. */
export const putAwayNoteAway = ({ instanceId, at }: AwayNote): Promise<void> =>
  hubDone(
    hub.api.instances({ id: instanceId })["away-note"]["put-away"].post({ at })
  );
