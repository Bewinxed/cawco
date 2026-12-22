/**
 * Whether the fleet's first machine was welcomed on this hub
 * (`/api/first-run`), read on connect: the first run plays Caw's arrival
 * while it was not, and says so as it does, so no reload and no other
 * browser plays it again.
 */
import { detach } from "@cawco/core/detach";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { load } from "../hub/load";

const state = $state<{ machineWelcomed: boolean | null }>({
  machineWelcomed: null,
});

/** Reads it; unread, nothing is played. */
export async function readFirstRun(): Promise<void> {
  const read = await load(hubData(hub.api["first-run"].get()));
  if (read) {
    state.machineWelcomed = read.machineWelcomed;
  }
}

/** The first machine is welcomed now: kept on the hub. */
export function machineWelcomed(): void {
  state.machineWelcomed = true;
  detach(
    hubData(hub.api["first-run"]["machine-welcomed"].post()),
    "keep the first machine's welcome"
  );
}

/** The fleet's first machine still waits for its welcome; false until read. */
export const welcomeOwed = (): boolean => state.machineWelcomed === false;
