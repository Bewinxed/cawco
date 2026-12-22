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
 * The hub names where it opens (`POST /api/artifacts/:artifact/tab`: the
 * origin its panel's frame loads, its place there, and a ticket into that
 * origin bound to this device), for the person alone: a paired browser's
 * link brings its cookie and no page's key, so it is answered a page of a
 * few lines that shows the key and goes where it is told ({@link goesOn});
 * a trusted hub's, and an agent's browser, is sent on at once. This server picks the route its own host
 * reaches (core `previewRoute`) and sends the browser through the origin's
 * entry, which sets the pass and goes on to the place (hub
 * preview-access.ts). A place the link names (`?pin=`, `?card=`,
 * `?change=`) rides on as the overlay's (`#cawco-pin=` and the like), which
 * it takes off the address before the page reads it. A link always opens
 * now: the ticket is minted as the link is followed, never written into it.
 * A refusal (no such artifact, a browser, every preview port in use) is
 * said on a page of its own, with the way back to the dashboard.
 *
 * A tab already on the artifact, which its page or the person loaded again,
 * comes round by here too (`?to=`, core `ROUND_PARAM`, hub preview-server/
 * serve.ts `sentRound`): the key it shows is what makes that load the
 * person's again, and it goes back to where it was.
 */
import { PAGE_KEY_HEADER, PAGE_KEY_KEPT } from "@cawco/core/page-key";
import { OPENED_PARAM, ROUND_PARAM } from "@cawco/core/page-writes";
import { previewEnterUrl, previewRoute } from "@cawco/core/preview/routes";
import { decisionsWords } from "@cawco/core/words/decisions";
import { previewWords } from "@cawco/core/words/preview";
import { z } from "zod";
import { ownOrigin } from "#lib/cawco/own-origin.js";
import { hubThrough } from "#lib/platform/hub.js";
import { HUB_UNREACHABLE, hubAsk, hubRefusal } from "#lib/platform/hub-read.js";
import type { RequestEvent, RequestHandler } from "./$types";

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
const refusedPage = (why: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${escaped(previewWords.tabNotOpened)}</title><style>body{font:14px/20px system-ui,sans-serif;max-inline-size:60ch;margin:48px auto;padding:0 16px}h1{font-size:18px;line-height:24px;font-weight:500;margin:0 0 8px}p{margin:0 0 16px}</style></head><body><h1>${escaped(previewWords.tabNotOpened)}</h1><p>${escaped(why)}</p><p><a href="/session">${escaped(previewWords.tabBack)}</a></p></body></html>`;

const refused = (why: string): Response =>
  new Response(refusedPage(why), {
    status: 502,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });

/** The page's body: what it asks this route with ({@link POST}). */
const GoesOnSchema = z.object({ hash: z.string() });

/**
 * The page a paired browser's link is answered: its script shows this
 * origin's page key ({@link POST}) and goes on. A tab sent round that gets no
 * answer (no key held, the hub away) goes back as it is, to be shown with
 * nothing of the person's written on it; an address on another host is none
 * it was sent from. Any other says why, with the way to the dashboard.
 */
const goesOn = (): Response =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>CawCo</title></head><body><script>${KEYED_ON}</script></body></html>`,
    { headers: PAGE_HEADERS }
  );

const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "cross-origin-opener-policy": "same-origin",
};

const KEYED_ON = `(async()=>{
let key=null;try{key=localStorage.getItem(${JSON.stringify(PAGE_KEY_KEPT)})}catch{}
const said=await fetch(location.href,{method:"POST",headers:{"content-type":"application/json",...(key?{${JSON.stringify(PAGE_KEY_HEADER)}:key}:{})},body:JSON.stringify({hash:location.hash})}).catch(()=>null);
if(said?.ok){location.replace((await said.json()).location);return}
const round=new URL(location.href).searchParams.get(${JSON.stringify(ROUND_PARAM)});
if(round)try{const {u}=JSON.parse(atob(round.split(".")[0].replaceAll("-","+").replaceAll("_","/")));const to=new URL(u);const under=location.hostname.split(".").slice(1).join(".");
if(to.hostname===location.hostname||(under.includes(".")&&to.hostname.endsWith("."+under))){to.searchParams.set(${JSON.stringify(OPENED_PARAM)},"1");to.hash=location.hash;location.replace(to.href);return}}catch{}
document.open();document.write(said?await said.text():${JSON.stringify(refusedPage(HUB_UNREACHABLE)).replaceAll("<", "\\u003c")});document.close();
})()`;

/** Where the hub sends `event`'s browser, or its refusal: asked as whoever asks, by what they brought. */
async function whereTo(
  event: RequestEvent,
  hash: string
): Promise<{ location: string } | { refused: string; status: number }> {
  const { params, url } = event;
  const key = event.request.headers.get(PAGE_KEY_HEADER);
  const back = url.searchParams.get(ROUND_PARAM) ?? undefined;
  const asked = await hubAsk(
    hubThrough(event.fetch)
      .api.artifacts({ artifact: params.id })
      .tab.post(
        { ...(back === undefined ? {} : { back }) },
        key ? { headers: { [PAGE_KEY_HEADER]: key } } : {}
      )
  ).catch(() => null);
  if (!asked) {
    return { refused: HUB_UNREACHABLE, status: 502 };
  }
  if (!asked.ok) {
    return {
      refused: hubRefusal(asked.refused).message,
      status: asked.refused.response?.status ?? 502,
    };
  }
  if (asked.value.back !== undefined) {
    const to = new URL(asked.value.back);
    return {
      location: previewEnterUrl(
        to.origin,
        asked.value.ticket,
        `${to.pathname}${to.search}${hash}`
      ),
    };
  }
  const { address, place, ticket } = asked.value;
  const route = previewRoute(address, new URL(ownOrigin(event)));
  if (!route) {
    return { refused: decisionsWords.noAddress, status: 502 };
  }
  const linked = LINKED.find((name) => url.searchParams.has(name));
  const at = linked
    ? `#cawco-${linked}=${encodeURIComponent(url.searchParams.get(linked) ?? "")}`
    : "";
  return {
    location: previewEnterUrl(route.origin, ticket, `${place}${at}`),
  };
}

const PAIR_FIRST = 401;

export const GET: RequestHandler = async (event) => {
  const to = await whereTo(event, "");
  if ("refused" in to) {
    return to.status === PAIR_FIRST ? goesOn() : refused(to.refused);
  }
  // The one origin the hub named is the only one this route sends a browser
  // to, in a window no opener keeps: a page's script that opens this link
  // holds no window the page loads in, so the load the entry marks as the
  // person's (hub preview-access.ts `mintLoadMark`) gets the page's write
  // key however it was followed, a link in a chat or a mail included.
  return new Response(null, {
    status: 302,
    headers: {
      location: to.location,
      "cache-control": "no-store",
      "cross-origin-opener-policy": "same-origin",
    },
  });
};

/** What {@link goesOn}'s page asks, with its key: where it goes, or the page that says why it doesn't. */
export const POST: RequestHandler = async (event) => {
  const { hash } = GoesOnSchema.parse(await event.request.json());
  const to = await whereTo(event, hash);
  return "refused" in to
    ? refused(to.refused)
    : Response.json(to, { headers: { "cache-control": "no-store" } });
};
