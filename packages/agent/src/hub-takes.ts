/**
 * What the hub this machine is joined to does for a session whose place is
 * away, as it said at the last register (core stream.ts `RegisterAckPayload`).
 *
 * On disk, beside the records of the stores (core paths `conversationStoresDir`)
 * that are read by it: a session's host reads those records in a process of
 * its own (harnesses/pi-runtime.ts, harnesses/agy-runtime.ts), as the stores
 * thread does in its own, and none of them hears the hub. The agent alone
 * writes it, as it registers; it stands until another hub answers.
 */
import { join } from "node:path";
import { conversationStoresDir } from "@cawco/core/paths/harnesses";
import { readRecordSync, writeStateFileSync } from "@cawco/core/state-file";
import type { RegisterAckPayload } from "@cawco/core/stream";
import { z } from "zod";

/**
 * `waits`: the hub waits for a place that is away. It names what ran in each
 * store (conversation-store.ts `nameStores`), where one from before leaves a
 * store its word, as ever; and it keeps what a session was sent for a store
 * that does not read, and an open work item for a folder that is gone, and
 * starts the session once that is back (hub places-back.ts).
 */
const HubTakesSchema = z.object({ waits: z.boolean() });
type HubTakes = z.infer<typeof HubTakesSchema>;

const hubFile = (): string => join(conversationStoresDir(), "hub.json");

/** What this build's own hub does, for a machine no hub has answered yet. */
const OURS: HubTakes = { waits: true };

/** What the hub does; this build's own while what it said does not read. */
export const hubTakes = (): HubTakes => {
  try {
    return readRecordSync(hubFile(), HubTakesSchema) ?? OURS;
  } catch (error) {
    console.warn(
      `[agent] what the hub does for a session that waits can't be read, so it is taken to be one of this build: ${error instanceof Error ? error.message : String(error)}`
    );
    return OURS;
  }
};

/** The hub answered a register with `ack`: what it does, kept for every process of this machine's sessions. */
export const noteHubTakes = (ack: RegisterAckPayload): void => {
  const says: HubTakes = { waits: ack.namesConversations === true };
  if (Bun.deepEquals(hubTakes(), says)) {
    return;
  }
  try {
    writeStateFileSync(hubFile(), JSON.stringify(says));
  } catch (error) {
    console.warn(
      `[agent] what the hub does for a session that waits could not be kept: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};
