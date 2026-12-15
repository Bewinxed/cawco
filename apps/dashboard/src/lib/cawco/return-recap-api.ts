/**
 * The recap standing over a session's composer (hub return-recap.ts), put
 * away. Throws the hub's refusal in its words.
 */
import { hub } from "#lib/platform/hub.js";
import { hubDone } from "#lib/platform/hub-read.js";

/** Puts away what stands over session `instanceId`'s composer, up to its recap `line`. */
export const putRecapAway = (instanceId: string, line: string): Promise<void> =>
  hubDone(
    hub.api.instances({ id: instanceId }).recaps({ line })["put-away"].post()
  );
