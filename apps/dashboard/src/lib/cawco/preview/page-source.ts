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

import {
  type ArtifactAddress,
  markedPlace,
  PREVIEW_CLEAR_PATH,
  previewRoute,
} from "@cawco/core/preview/routes";
import { decisionsWords } from "@cawco/core/words/decisions";
import { previewWords } from "@cawco/core/words/preview";
import { hub } from "#lib/platform/hub.js";
import { type HubAsked, hubAsk, hubRefusal } from "#lib/platform/hub-read.js";
import { heldFetch } from "#lib/platform/leaving.js";
import { framesStandAlone } from "#lib/platform/lone-frame.svelte.js";
import { addressAhead } from "./tab-ahead";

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
): Promise<
  { origin: string; byHost: boolean; src: string } | { problem: string }
> {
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
 * `address`, asked for one load, once the browser let go of what it kept for
 * its origin (core `PREVIEW_CLEAR_PATH`); any other as it is. An origin that
 * doesn't answer says so as its frame loads.
 */
const cleared = async (address: ArtifactAddress): Promise<ArtifactAddress> => {
  const origin = address.once && previewRoute(address, location)?.origin;
  if (origin) {
    await heldFetch(`${origin}${PREVIEW_CLEAR_PATH}`, {
      mode: "no-cors",
      // Sent with none, Chromium clears nothing.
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
): Promise<{ address: ArtifactAddress } | { problem: string }> {
  const asked = await call.catch(() => null);
  if (!asked) {
    return { problem: previewWords.notOpenedLine };
  }
  return asked.ok
    ? { address: await cleared(asked.value) }
    : { problem: hubRefusal(asked.refused).message };
}

/** Where `origin` (a project's, a session's) is served now, its listener started when it has none; or the hub's refusal. A page's is asked for a frame that stands alone (LoneFrame, platform/lone-frame.svelte.ts). */
export const originAddress = (
  origin: PageOrigin
): Promise<{ address: ArtifactAddress } | { problem: string }> =>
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
): Promise<{ address: ArtifactAddress } | { problem: string }> => {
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
