/**
 * Where a page is loaded from by its id, whichever artifact a panel shows:
 * `/__cawco/page/<id>/` on the origin that serves it (hub artifact-pages.ts
 * `originKeyOf`), which the hub names for the page itself ({@link
 * PageOrigin} `artifact`): an HTML page on an origin of its own, which no
 * other page shares (core page-writes.ts); a project's decision page on its
 * project's origin, for the project's life and whether or not the session
 * that wrote it stands; any other page on its session's. The Decisions tab's live page (PageFrame) loads a page
 * this way, at its own address on either route, at once: a frame the origin turns
 * away (no pass yet) enters through the entry then (preview/pass.ts
 * `entryTo`).
 */

import { Backoff, type BackoffPolicy } from "@cawco/core/backoff";
import { detach } from "@cawco/core/detach";
import {
  type ArtifactAddress,
  markedPlace,
  previewRoute,
  readyUrl,
} from "@cawco/core/preview/routes";
import { decisionsWords } from "@cawco/core/words/decisions";
import { previewWords } from "@cawco/core/words/preview";
import { hub } from "#lib/platform/hub.js";
import {
  type HubAsked,
  hubAsk,
  hubFailure,
  hubRefusal,
} from "#lib/platform/hub-read.js";
import { hubWire } from "#lib/platform/hub-wire.svelte.js";
import { heldFetch } from "#lib/platform/leaving.js";
import { framesStandAlone } from "#lib/platform/lone-frame.svelte.js";
import { addressAhead } from "./tab-ahead";

/** Why no address came. `full`: every preview port is in use, so one opens it once it is free; `away`: the hub didn't answer, as while it restarts, whoever said so in its place (the dashboard, or a proxy in front of it), so it opens once it does ({@link untilOpen}). */
export interface Unopened {
  away?: true;
  full?: true;
  problem: string;
}

/**
 * A hub that didn't answer, asked again: at once for the first second of a
 * restart, then every five, for ten minutes; then only as the tab comes back
 * into view. Our calls.
 */
const AWAY_ASKS: BackoffPolicy = {
  firstMs: 500,
  mostMs: 5000,
  giveUp: { afterMs: 10 * 60_000 },
};

/** How often a frame with no preview port free for it asks again, ms. Our call. */
const PORT_ASKS_MS = 3000;

/**
 * Asks where a frame loads, each answer told `heard`. While every preview
 * port is in use it asks again by itself until one is free, and only while
 * `seen`: a frame nobody looks at takes no port from one somebody does. A hub
 * that didn't answer is asked again as well ({@link AWAY_ASKS}).
 * What it returns stops it.
 */
export const untilOpen = <T extends object>(
  ask: () => Promise<T | Unopened>,
  heard: (found: T | Unopened) => void,
  seen = (): boolean => true
): (() => void) => {
  let live = true;
  let next: ReturnType<typeof setTimeout> | undefined;
  const away = new Backoff(AWAY_ASKS);
  const again = async (): Promise<void> => {
    if (document.visibilityState === "visible" && seen()) {
      await asks();
    } else {
      next = setTimeout(again, PORT_ASKS_MS);
    }
  };
  const asks = async (): Promise<void> => {
    const found = await ask();
    if (!live) {
      return;
    }
    heard(found);
    if ("full" in found && found.full) {
      next = setTimeout(again, PORT_ASKS_MS);
    }
    if (!("away" in found && found.away)) {
      away.succeeded();
      return;
    }
    const step = away.failed();
    if (step.kind === "wait") {
      next = setTimeout(again, step.ms);
    }
  };
  const shown = () => {
    if (document.visibilityState === "visible" && away.gaveUp) {
      away.again();
      detach(asks(), "preview address");
    }
  };
  document.addEventListener("visibilitychange", shown);
  detach(asks(), "preview address");
  return () => {
    live = false;
    clearTimeout(next);
    document.removeEventListener("visibilitychange", shown);
  };
};

/** The origin asked for: the one that serves a page, by the page (`artifact`); a session's. */
export type PageOrigin = { artifact: string } | { instance: string };

/**
 * Where `origin`'s pages are served and the page at `wanted` there: its
 * origin (the only one its frame's messages are heard from), whether it is
 * entered by host name, and its address; or why it can't be.
 */
export async function pageSource(
  origin: PageOrigin,
  wanted: string
): Promise<{ origin: string; byHost: boolean; src: string } | Unopened> {
  const asked = await originAddress(origin);
  if ("problem" in asked) {
    return asked;
  }
  const route = previewRoute(asked.address, location);
  if (!route) {
    return { problem: decisionsWords.noAddress };
  }
  return {
    origin: route.origin,
    byHost: route.byHost,
    src: `${route.origin}${markedPlace(route.origin, wanted, asked.address.mark)}`,
  };
}

/**
 * `address` once this browser is ready to load there (core `readyUrl`): let
 * in, and let go of what it kept for an origin made for the load. An origin
 * that doesn't answer says so as its frame loads.
 */
const readied = async (address: ArtifactAddress): Promise<ArtifactAddress> => {
  const origin = previewRoute(address, location)?.origin;
  const ready = origin ? readyUrl(address, origin) : null;
  if (ready !== null) {
    await heldFetch(ready, {
      mode: "no-cors",
      // Its answer sets the pass; and sent with none, Chromium lets go of nothing.
      credentials: "include",
      cache: "no-store",
    }).catch(() => undefined);
  }
  return address;
};

/**
 * Where the hub serves what `route` names (a `preview-address` route), its
 * listener started when it has none; or why it can't, in the hub's own
 * words: every preview port in use is said as the hub says it (hub
 * preview-ports.ts `preview-ports-taken`), wherever a frame of it stands.
 */
async function addressAt(
  call: Promise<HubAsked<ArtifactAddress>>
): Promise<{ address: ArtifactAddress } | Unopened> {
  const asked = await call.catch(() => null);
  if (!asked) {
    return { away: true, problem: previewWords.notOpenedLine };
  }
  if (asked.ok) {
    return { address: await readied(asked.value) };
  }
  const problem = hubRefusal(asked.refused).message;
  if (!hubWire.signed(asked.refused.response)) {
    return { away: true, problem };
  }
  return hubFailure(asked.refused).code === "preview-ports-taken"
    ? { full: true, problem }
    : { problem };
}

/** Where `origin` (a project's, a session's) is served now, its listener started when it has none; or the hub's refusal. A page's is asked for a frame that stands alone (LoneFrame, platform/lone-frame.svelte.ts). */
export const originAddress = (
  origin: PageOrigin
): Promise<{ address: ArtifactAddress } | Unopened> =>
  "artifact" in origin
    ? addressAt(
        hubAsk(
          hub.api
            .artifacts({ artifact: origin.artifact })
            ["preview-address"].post({ alone: framesStandAlone() })
        )
      )
    : addressAt(
        hubAsk(
          hub.api.instances({ id: origin.instance })["preview-address"].post()
        )
      );

/**
 * Where artifact `id` is served now (hub preview-routes.ts
 * `/api/artifacts/:artifact/preview-address`), its origin opened when it
 * has none; or the hub's refusal. A pane whose frame names no origin asks
 * it (PreviewPane): the panel, an artifact's tab, a task's review. `alone`:
 * that frame stands where no other window reaches it (platform/lone-frame.svelte.ts).
 */
export const artifactAddress = async (
  id: string,
  { alone }: { alone: boolean }
): Promise<{ address: ArtifactAddress } | Unopened> => {
  // Its own tab's head asked already (tab-ahead.ts).
  const ahead = await addressAhead(id);
  return ahead
    ? { address: ahead }
    : addressAt(
        hubAsk(
          hub.api.artifacts({ artifact: id })["preview-address"].post({ alone })
        )
      );
};
