/**
 * Whether the dashboard now serving this tab is a newer build than the tab
 * itself. Nothing here shows anything: the update toast
 * (updates/update-toast.svelte.ts) offers the reload, which goes by itself
 * once the tab is in the background or the person is away.
 *
 * The build bakes its version (the commit, `kit.version.name` in
 * vite.config.ts) into the page. The comparison is with the build the
 * dashboard's server is RUNNING, `_app/running-version.json` (serve.ts),
 * which is the build a reload is answered with. SvelteKit's own
 * `updated.check()` reads `_app/version.json` off the disk instead, and a
 * deploy swaps the new build onto the disk before the server restarts into
 * it: a tab asked to reload then was handed the old build again and asked a
 * second time.
 *
 * It runs on every socket open. The socket is relayed through the dashboard's
 * own server (serve.ts), so a dashboard restart always drops it and the
 * reconnect is the moment to ask.
 *
 * A build that also raises the wire (`WIRE_PROTOCOL`) is offered the same
 * way: a tab built for the older wire misreads the hub, so it stops reading
 * it while the toast stands, and asks again until the dashboard serves the
 * new build ({@link awaitNewerBuild}).
 */

import { Backoff, type BackoffPolicy } from "@cawco/core/backoff";
import { QUIET_MS, readWithin } from "@cawco/core/bounded";
import { detach } from "@cawco/core/detach";
import { z } from "zod";
import { hubWire } from "#lib/platform/hub-wire.js";
import { heldFetch } from "#lib/platform/leaving.js";
import { version } from "$app/env";

let newer = $state<string | null>(null);

/** The build the dashboard serves, when it is not this tab's; otherwise null. */
export const newerBuild = (): string | null => newer;

/**
 * The build a reload loads now, or null when the server can't be reached or
 * said nothing for {@link QUIET_MS}: one ask stands at a time, so one left
 * waiting for good would be the page's last, and it would never learn of a
 * newer build again.
 */
async function runningBuild(): Promise<string | null> {
  const asked = await readWithin(QUIET_MS, async (signal) => {
    const response = await heldFetch("/_app/running-version.json", {
      cache: "no-store",
      signal,
    });
    return response.ok
      ? z.object({ version: z.string() }).parse(await response.json()).version
      : null;
  }).catch(() => null);
  return asked?.kind === "answered" ? asked.value : null;
}

/** The ask on its way: a page on an older wire asks on every snapshot, and one ask at a time is enough. */
let asking: Promise<void> | null = null;

export function checkServedBuild(): Promise<void> {
  asking ??= runningBuild()
    .then((running) => {
      if (running !== null && running !== version) {
        newer = running;
        hubWire.offerUpdate();
      }
    })
    .finally(() => {
      asking = null;
    });
  return asking;
}

/**
 * How often a page that waits for its new build asks for it. An update has
 * the dashboard on the new build before the hub answers, so the first ask
 * finds it; the rest are for an ask that got no answer, and for a hub started
 * ahead of its dashboard's build.
 */
const BUILD_ASKS: BackoffPolicy = {
  firstMs: 1000,
  mostMs: 30_000,
  giveUp: {
    never:
      "a page whose socket reads nothing of its hub has no other way back to it than the new build",
  },
};

let waits: ReturnType<typeof setTimeout> | undefined;

/** Asks which build the dashboard serves until it is another than this page's, or `wanted` says the page needs none. */
export function awaitNewerBuild(
  wanted: () => boolean,
  tries = new Backoff(BUILD_ASKS)
): void {
  clearTimeout(waits);
  detach(
    checkServedBuild().then(() => {
      clearTimeout(waits);
      const step = tries.failed();
      if (newer === null && wanted() && step.kind !== "gave-up") {
        waits = setTimeout(() => awaitNewerBuild(wanted, tries), step.ms);
      }
    }),
    "awaitNewerBuild"
  );
}
