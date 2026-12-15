/**
 * The return's recap line's button (hub return-recap.ts `wake`): the
 * session it is drawn in is asked, once, to catch the person up.
 */
import { hub } from "#lib/platform/hub.js";
import { hubDone } from "#lib/platform/hub-read.js";

/** Sends session `instanceId` the turn its recap `line` offers; throws the hub's refusal in its words. */
export async function wakeFromRecap(
  instanceId: string,
  line: string
): Promise<void> {
  await hubDone(
    hub.api.instances({ id: instanceId }).recaps({ line }).wake.post()
  );
}
