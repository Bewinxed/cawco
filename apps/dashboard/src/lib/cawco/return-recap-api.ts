/**
 * The acts of the recap standing over a session's composer (hub
 * return-recap.ts): the session asked, once, to catch the person up, and
 * the recap put away. Each throws the hub's refusal in its words.
 */
import { hub } from "#lib/platform/hub.js";
import { hubDone } from "#lib/platform/hub-read.js";

const recapOn = (instanceId: string, line: string) =>
  hub.api.instances({ id: instanceId }).recaps({ line });

/** Sends session `instanceId` the turn its recap `line` offers. */
export const wakeFromRecap = (
  instanceId: string,
  line: string
): Promise<void> => hubDone(recapOn(instanceId, line).wake.post());

/** Puts away what stands over session `instanceId`'s composer, up to its recap `line`. */
export const putRecapAway = (instanceId: string, line: string): Promise<void> =>
  hubDone(recapOn(instanceId, line)["put-away"].post());
