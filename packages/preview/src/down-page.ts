/**
 * The proxy's own page for a hop that did not answer ({@link downPage}),
 * drawn as the dashboard draws every frame's down state (dashboard
 * FrameDown.svelte): an own page (own-page.ts) with Try again, and the
 * machine's own words under Show details. A frame that
 * hears its `cawco:down` draws its own state over it; read in a tab of its
 * own, or in a frame that did not hear it yet, it is that state itself. In a
 * tab of its own it also comes back by itself ({@link comesBackScript}), as
 * a frame's page does by the page that holds it (dashboard
 * frame-again.svelte.ts).
 */

import { gatedLineScript } from "@cawco/core/browser-gate";
import {
  PREVIEW_DOWN_META,
  PREVIEW_WHY_META,
  type PreviewDown,
} from "@cawco/core/preview/protocol";
import { PREVIEW_PING_HEADER } from "@cawco/core/preview/reach";
import { PREVIEW_PING_PATH } from "@cawco/core/preview/routes";
import { GATED_PAGE_WORDS } from "@cawco/core/words/browser";
import { type DownNames, downState } from "@cawco/core/words/preview-down";
import { type DownScene, downScene } from "./down-scene";
import { escapeHtml, failedWays, figureBox } from "./empty-page";
import {
  PAGE_FAILED,
  PREVIEW_GONE,
  PREVIEW_HUB,
  PREVIEW_MACHINE,
  PREVIEW_SERVER,
} from "./figures";
import { ownPage } from "./own-page";

/**
 * The hops whose page loads again once the origin's ping says it serves: the
 * way to the preview's server, which the ping looks at. Never `server`: the
 * agent takes a page's load as the person asking for it to start again (agent
 * preview.ts `staged`), so a timer would go on restarting a broken one. Never
 * `hub`: the preview server answers the ping without it.
 */
const COMES_BACK: ReadonlySet<PreviewDown> = new Set([
  "machine",
  "reach",
  "workspace",
]);

/** Each down state's figure (down-scene.ts). */
const FIGURE: Record<DownScene, string> = {
  "page-failed": PAGE_FAILED,
  "preview-gone": PREVIEW_GONE,
  "preview-hub": PREVIEW_HUB,
  "preview-machine": PREVIEW_MACHINE,
  "preview-server": PREVIEW_SERVER,
};

/** The ping's asks: from 2 s, doubling to 30 s, for as long as the tab is shown, as a frame's are (dashboard frame-again.svelte.ts `DOWN_PROBES`). */
const ASKS = { firstMs: 2000, mostMs: 30_000 } as const;
/** How long one ask waits for its answer. */
const ASK_MS = 10_000;
/**
 * How many times in a row the page loads itself: the ping says a sleeping
 * server could be woken, not that its load will stand, so a load it allowed
 * can end on this page again, which would ask, hear yes and load without end.
 * Counted in the tab's session storage, as a load forgets the rest; Try again,
 * or {@link LOADS_FORGOTTEN_MS} since the last, starts the count over.
 */
const LOADS_IN_A_ROW = 3;
const LOADS_FORGOTTEN_MS = 10 * 60_000;
const LOADS_KEY = "cawco-down-loads";

/**
 * In a tab of its own, shown: the origin's ping asked until it says the
 * origin serves, then the page loaded again. Never while its details are
 * open, which someone is reading: it loads as they close them. A tab hidden
 * asks nothing, and starts over as it is shown.
 */
const comesBackScript = (): string => `
if(window.parent===window){
  const details=document.querySelector("details");
  const loads=()=>{try{const k=JSON.parse(sessionStorage.getItem("${LOADS_KEY}"));return k&&Date.now()-k.at<${LOADS_FORGOTTEN_MS}?k.n:0}catch{return 0}};
  let tries=loads(),timer=0,asking=false,serves=false;
  const load=()=>{
    if(details&&details.open)return;
    try{sessionStorage.setItem("${LOADS_KEY}",JSON.stringify({n:loads()+1,at:Date.now()}))}catch{return}
    location.reload();
  };
  const next=()=>{
    if(!document.hidden&&!timer&&!asking&&!serves)timer=setTimeout(ask,Math.min(${ASKS.mostMs},${ASKS.firstMs}*2**tries++));
  };
  const ask=async()=>{
    timer=0;asking=true;
    try{
      const r=await fetch("${PREVIEW_PING_PATH}",{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(${ASK_MS})});
      serves=r.ok&&r.headers.has("${PREVIEW_PING_HEADER}")&&await r.text()==="ok";
    }catch{}
    asking=false;
    if(serves)load();else next();
  };
  if(loads()<${LOADS_IN_A_ROW}){
    document.addEventListener("visibilitychange",()=>{clearTimeout(timer);timer=0;tries=loads();next()});
    details?.addEventListener("toggle",()=>{if(serves)load()});
    next();
  }
}`;

/**
 * The page for hop `down`: its kind and the machine's words (`why`) in its
 * meta for a reader on no page (core `downOf`), its title, its line and its
 * details from the shared down state (core `downState`; `server`, what brings
 * a stopped one back, where its sender knows), Try again a
 * reload, and both posted to its parent as `cawco:down` for a frame that
 * draws its own state over it. A closed preview read in an agent's browser
 * says the call that opens it in its line (core `GATED_PAGE_WORDS`).
 * `request`, the one it answers, when the page may load again by itself: a
 * form's post never does, as a load would send it again or lose what it held.
 */
export function downPage(
  down: PreviewDown,
  why: string | undefined,
  {
    request,
    server,
  }: { request?: Request | undefined; server?: DownNames["server"] } = {}
): string {
  const { details, line, title } = downState(
    down,
    why ?? null,
    server ? { server } : {}
  );
  const said = why
    ? `<meta name="${PREVIEW_WHY_META}" content="${escapeHtml(why)}">`
    : "";
  // `<` as its escape, so nothing in `why` can close the script.
  const message = JSON.stringify({
    type: "cawco:down",
    down,
    why: why ?? null,
  }).replaceAll("<", "\\u003c");
  const comesBack = request?.method === "GET" && COMES_BACK.has(down);
  // Try again loads the page afresh.
  const script = `<script>document.querySelector("[data-again]").addEventListener("click",()=>{try{sessionStorage.removeItem("${LOADS_KEY}")}catch{}location.reload()});if(window.parent!==window)window.parent.postMessage(${message},"*")${comesBack ? comesBackScript() : ""}</script>`;
  // A closed preview read in an agent's browser names the call that opens it.
  const agents =
    down === "closed"
      ? gatedLineScript("[data-slot=empty] p", GATED_PAGE_WORDS.closed)
      : "";
  return ownPage({
    line,
    marked: ` data-down="${down}" role="alert"`,
    meta: `<meta name="${PREVIEW_DOWN_META}" content="${down}">${said}`,
    picture: figureBox(FIGURE[downScene(down)]),
    scripts: `${agents}${script}`,
    title,
    ways: failedWays(details ? { text: details } : null),
  });
}
