/**
 * Opening the hub to the person's networks, as this page holds it (hub
 * open-network.ts, `GET /api/listens`): the addresses other devices open
 * CawCo at, and the opening while it runs. The hub and this dashboard's
 * server both start again to do it, so a read that fails on the way is the
 * opening under way, never its failure: that is the hub's to say, once it
 * answers again.
 */
import { hub } from "#lib/platform/hub.js";
import { failureWords, hubData } from "#lib/platform/hub-read.js";
import { readAuth } from "./hub-auth.svelte";

/** How often the hub is asked whether it has opened. Our choice. */
const LOOK_MS = 1000;
/** How long an opening may go without the hub's word on it before the page says it doesn't know. Our choice: a restart of the hub takes seconds. */
const OPENS_WITHIN_MS = 90_000;

export const network = $state<{
  /** The dashboard's address on each network the hub's computer is on; null until read. */
  addresses: { label: string; url: string }[] | null;
  opening: boolean;
  /** Why it wasn't opened, or its addresses couldn't be read. */
  problem: string | null;
}>({ addresses: null, opening: false, problem: null });

/** The hub's word on where it answers, taken into {@link network}. */
const look = async () => {
  const read = await hubData(hub.api.listens.get());
  network.addresses = read.addresses;
  return read;
};

export async function readNetwork(): Promise<void> {
  try {
    const { problem } = await look();
    network.problem = problem;
  } catch (error) {
    network.problem = failureWords(error);
  }
}

/** Opens the hub to the person's networks, and waits until it answers on them. */
export async function openToNetwork(): Promise<void> {
  network.opening = true;
  network.problem = null;
  try {
    await hubData(hub.api.listens.open.post());
    const until = Date.now() + OPENS_WITHIN_MS;
    for (;;) {
      await new Promise((resolve) => {
        setTimeout(resolve, LOOK_MS);
      });
      const read = await look().catch(() => null);
      if (read?.listens === "network") {
        await readAuth();
        return;
      }
      if (read?.problem) {
        network.problem = read.problem;
        return;
      }
      if (Date.now() > until) {
        network.problem =
          "The hub hasn't answered since it began to open. On its computer, cawco status says why.";
        return;
      }
    }
  } catch (error) {
    network.problem = failureWords(error);
  } finally {
    network.opening = false;
  }
}
