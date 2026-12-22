/**
 * An artifact's link as it was written until 2026-12-23, and as the Apple
 * apps still write it: `/artifact/<id>`, sent on to the artifact's own tab,
 * `/preview/<id>`, at the pin, card or change it names (preview/tab-href.ts).
 * An agent's browser that follows one reads the page itself, where
 * `artifact_browse` would open it: the hub knows it by its pass (hub
 * preview-routes.ts `followed`).
 *
 * With `?to=` (core `ROUND_PARAM`) it is the way back of a paired browser's
 * tab that stands on a page the previewed page opened itself, at another
 * address than the artifact's own (hub preview-server/serve.ts `sentRound`).
 * The hub takes the tab's load for the person's only on a request that shows
 * this origin's page key, which a navigation carries none of: the tab is
 * answered a page of a few lines that shows it ({@link POST}) and goes back
 * where it was, by the entry of the origin that serves it (hub
 * preview-access.ts), which sets the pass and marks the load.
 */
import { PAGE_KEY_HEADER, PAGE_KEY_KEPT } from "@cawco/core/page-key";
import { OPENED_PARAM, ROUND_PARAM } from "@cawco/core/page-writes";
import { previewEnterUrl } from "@cawco/core/preview/routes";
import { previewWords } from "@cawco/core/words/preview";
import { redirect } from "@sveltejs/kit";
import { z } from "zod";
import { placeLinked, previewTabHref } from "#lib/cawco/preview/tab-href.js";
import { hubThrough } from "#lib/platform/hub.js";
import { HUB_UNREACHABLE, hubAsk, hubRefusal } from "#lib/platform/hub-read.js";
import type { RequestEvent, RequestHandler } from "./$types";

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
 * The page a tab sent round is answered: its script shows this origin's page
 * key ({@link POST}) and goes back. With no answer (no key held, the hub
 * away) it goes back as it is, to be shown with nothing of the person's
 * written on it; an address on another host is none it was sent from, and
 * the page says why, with the way to the dashboard.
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

/** Where `event`'s tab goes back to, or why it doesn't: asked as whoever asks, by the key they showed. */
async function backTo(
  event: RequestEvent,
  hash: string
): Promise<{ location: string } | { refused: string }> {
  const key = event.request.headers.get(PAGE_KEY_HEADER);
  const asked = await hubAsk(
    hubThrough(event.fetch).api["preview-round"].post(
      { to: event.url.searchParams.get(ROUND_PARAM) ?? "" },
      key ? { headers: { [PAGE_KEY_HEADER]: key } } : {}
    )
  ).catch(() => null);
  if (!asked) {
    return { refused: HUB_UNREACHABLE };
  }
  if (!asked.ok) {
    return { refused: hubRefusal(asked.refused).message };
  }
  const to = new URL(asked.value.address);
  return {
    location: previewEnterUrl(
      to.origin,
      asked.value.ticket,
      `${to.pathname}${to.search}${hash}`
    ),
  };
}

export const GET: RequestHandler = async ({ fetch, params, url }) => {
  if (url.searchParams.has(ROUND_PARAM)) {
    return goesOn();
  }
  // Refused, as a paired browser's cookie alone is, it is the person's to open.
  const followed = await hubAsk(
    hubThrough(fetch).api.artifacts({ artifact: params.id }).followed.get()
  ).catch(() => null);
  const page = followed?.ok ? followed.value.url : null;
  if (page !== null) {
    redirect(302, page, { external: [new URL(page).origin] });
  }
  redirect(302, previewTabHref(params.id, placeLinked(url.searchParams)));
};

/** What {@link goesOn}'s page asks, with its key: where it goes, or the page that says why it doesn't. */
export const POST: RequestHandler = async (event) => {
  const { hash } = GoesOnSchema.parse(await event.request.json());
  const to = await backTo(event, hash);
  return "refused" in to
    ? refused(to.refused)
    : Response.json(to, { headers: { "cache-control": "no-store" } });
};
