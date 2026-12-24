/**
 * Where an artifact's own tab loads it from, asked by the tab's head as its
 * HTML arrives (lib/cawco/preview/tab-ahead.ts): the address the hub serves
 * it at, for this load alone, and for a page the whole address its frame
 * loads, by the route this browser reaches (core `previewRoute`). The page
 * shows its key, which marks the load the person's (hub preview-access.ts).
 */
import { PAGE_KEY_HEADER } from "@cawco/core/page-key";
import {
  markedPlace,
  previewRoute,
  projectPagePlace,
  readyUrl,
} from "@cawco/core/preview/routes";
import { z } from "zod";
import { ownOrigin } from "#lib/cawco/own-origin.js";
import type { FrameAhead } from "#lib/cawco/preview/tab-ahead.js";
import { hubThrough } from "#lib/platform/hub.js";
import { hubAsk } from "#lib/platform/hub-read.js";
import type { RequestHandler } from "./$types";

/** What the head asks with: whether its frame stands where no other window reaches it (platform/lone-frame.svelte.ts). */
const AskSchema = z.object({ alone: z.boolean() });

export const POST: RequestHandler = async (event) => {
  const key = event.request.headers.get(PAGE_KEY_HEADER);
  const as = key ? { headers: { [PAGE_KEY_HEADER]: key } } : {};
  const artifact = hubThrough(event.fetch).api.artifacts({
    artifact: event.params.id,
  });
  const { alone } = AskSchema.parse(await event.request.json());
  const [address, found] = await Promise.all([
    hubAsk(artifact["preview-address"].post({ alone }, as)),
    hubAsk(artifact.get(as)),
  ]);
  if (!(address.ok && found.ok)) {
    // The pane asks for itself, and says why.
    return new Response(null, { status: 404 });
  }
  const route = previewRoute(address.value, new URL(ownOrigin(event)));
  return Response.json(
    {
      address: address.value,
      ready: route ? readyUrl(address.value, route.origin) : null,
      src:
        route && found.value.kind === "page"
          ? `${route.origin}${markedPlace(route.origin, projectPagePlace(event.params.id), address.value.mark)}`
          : null,
    } satisfies FrameAhead,
    { headers: { "cache-control": "no-store" } }
  );
};
