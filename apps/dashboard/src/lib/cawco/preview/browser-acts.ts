/**
 * The person's acts on a browser from its view in the panel (hub
 * browsers.ts routes): Take over unasked, Hand back, and a start for a
 * browser that is asleep or failed. Each answers null once the hub has it, else the hub's
 * sentence.
 */
import type { BrowserKey } from "@cawco/core/browser";
import { hub } from "#lib/platform/hub.js";
import { failureWords, hubDone } from "#lib/platform/hub-read.js";

const post = async (sent: Promise<void>): Promise<string | null> => {
  try {
    await sent;
    return null;
  } catch (error) {
    return failureWords(error);
  }
};

/** Take over from session `instanceId`'s panel. */
export const takeOverFromPanel = (
  key: BrowserKey,
  at: { instanceId: string; machineId: string }
): Promise<string | null> =>
  post(
    hubDone(
      hub.api.browsers({ key }).takeover.post({
        instanceId: at.instanceId,
        machineId: at.machineId,
      })
    )
  );

export const handBackFromPanel = (
  key: BrowserKey,
  machineId: string
): Promise<string | null> =>
  post(hubDone(hub.api.browsers({ key }).handback.post({ machineId })));

/** The person closed the passkey card: the page's request is refused, and every screen's card goes. */
export const refusePasskeyFromPanel = (
  key: BrowserKey,
  machineId: string
): Promise<string | null> =>
  post(
    hubDone(hub.api.browsers({ key })["passkey-refusal"].post({ machineId }))
  );

export const startFromPanel = (
  key: BrowserKey,
  machineId: string
): Promise<string | null> =>
  post(hubDone(hub.api.browsers({ key }).start.post({ machineId })));
