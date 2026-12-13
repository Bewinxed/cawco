/**
 * An artifact's link (Projects spec §5.10): its address on the dashboard,
 * `/artifact/<id>`, which every link to it names (a pin's Copy link, the
 * app's too, a task's result, a stale page's way back, the hub's notices),
 * sends the browser on to the artifact's own served address, where nothing
 * of the dashboard loads: the page and its assets, the overlay, and its
 * doc's socket. The overlay draws the comment tools there itself (preview
 * overlay/alone.ts). The panel's Open in new tab opens the pane itself in
 * a tab instead (routes/preview/[id]): its head and all its tools.
 *
 * The hub names where it opens (`GET /api/artifacts/:artifact/tab`: the
 * origin its panel's frame loads, its place there, and a ticket into that
 * origin bound to this device); this server picks the route its own host
 * reaches (core `previewRoute`) and sends the browser through the origin's
 * entry, which sets the pass and goes on to the place (hub
 * preview-access.ts). A place the link names (`?pin=`, `?card=`,
 * `?change=`) rides on as the overlay's (`#cawco-pin=` and the like), which
 * it takes off the address before the page reads it. A link always opens
 * now: the ticket is minted as the link is followed, never written into it.
 * A refusal (no such artifact, a browser, every preview port in use) is
 * said on a page of its own, with the way back to the dashboard.
 */
import { previewEnterUrl, previewRoute } from "@cawco/core/preview/routes";
import { decisionsWords } from "@cawco/core/words/decisions";
import { previewWords } from "@cawco/core/words/preview";
import { ownOrigin } from "#lib/cawco/own-origin.js";
import { hubThrough } from "#lib/platform/hub.js";
import { HUB_UNREACHABLE, hubAsk, hubRefusal } from "#lib/platform/hub-read.js";
import type { RequestHandler } from "./$types";

/** The places a link may name, as the overlay reads them off the address (overlay boot.ts `takeOwnAddress`). */
const LINKED = ["pin", "card", "change"] as const;

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};
const escaped = (text: string) =>
  text.replaceAll(/[&<>"]/gu, (char) => HTML_ESCAPES[char] ?? char);

/** Why the tab opened nothing, on a page of its own: the dashboard's code is no more loaded to say it than to show the artifact. */
const refused = (why: string): Response =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${escaped(previewWords.tabNotOpened)}</title><style>body{font:14px/20px system-ui,sans-serif;max-inline-size:60ch;margin:48px auto;padding:0 16px}h1{font-size:18px;line-height:24px;font-weight:500;margin:0 0 8px}p{margin:0 0 16px}</style></head><body><h1>${escaped(previewWords.tabNotOpened)}</h1><p>${escaped(why)}</p><p><a href="/session">${escaped(previewWords.tabBack)}</a></p></body></html>`,
    {
      status: 502,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    }
  );

export const GET: RequestHandler = async (event) => {
  const { params, url } = event;
  const asked = await hubAsk(
    hubThrough(event.fetch).api.artifacts({ artifact: params.id }).tab.get()
  ).catch(() => null);
  if (!asked) {
    return refused(HUB_UNREACHABLE);
  }
  if (!asked.ok) {
    return refused(hubRefusal(asked.refused).message);
  }
  const { address, place, ticket } = asked.value;
  const route = previewRoute(address, new URL(ownOrigin(event)));
  if (!route) {
    return refused(decisionsWords.noAddress);
  }
  const linked = LINKED.find((name) => url.searchParams.has(name));
  const hash = linked
    ? `#cawco-${linked}=${encodeURIComponent(url.searchParams.get(linked) ?? "")}`
    : "";
  // The one origin the hub named is the only one this route sends a browser
  // to, in a window no opener keeps: a page's script that opens this link
  // holds no window the page loads in, so the load the entry marks as the
  // person's (hub preview-access.ts `mintLoadMark`) gets the page's write
  // key however it was followed, a link in a chat or a mail included.
  return new Response(null, {
    status: 302,
    headers: {
      location: previewEnterUrl(route.origin, ticket, `${place}${hash}`),
      "cache-control": "no-store",
      "cross-origin-opener-policy": "same-origin",
    },
  });
};
