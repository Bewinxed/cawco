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
import { commonWords } from "@cawco/core/words/common";
import { downState } from "@cawco/core/words/preview-down";
import { shellWords } from "@cawco/core/words/shell";
import { escapeHtml, ownPage } from "./own-page";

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
  const details=document.getElementById("details");
  const loads=()=>{try{const k=JSON.parse(sessionStorage.getItem("${LOADS_KEY}"));return k&&Date.now()-k.at<${LOADS_FORGOTTEN_MS}?k.n:0}catch{return 0}};
  let tries=loads(),timer=0,asking=false,serves=false;
  const load=()=>{
    if(details&&!details.hidden)return;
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
    document.querySelector("[data-details]")?.addEventListener("click",()=>{if(serves)load()});
    next();
  }
}`;

/**
 * The page for hop `down`: its kind and the machine's words (`why`) in its
 * meta for a reader on no page (core `downOf`), its title from the shared
 * down state (core `downState`), `words` its sentence (the hop's
 * `DOWN_WORDS`, or its sender's own), `why` under Show details, Try again a
 * reload, and both posted to its parent as `cawco:down` for a frame that
 * draws its own state over it. A closed preview read in an agent's browser
 * says the call that opens it in its line (core `GATED_PAGE_WORDS`).
 * `request`, the one it answers, when the page may load again by itself: a
 * form's post never does, as a load would send it again or lose what it held.
 */
export function downPage(
  down: PreviewDown,
  why: string | undefined,
  words: string,
  request?: Request
): string {
  const { title } = downState(down, why ?? null);
  const said = why
    ? `<meta name="${PREVIEW_WHY_META}" content="${escapeHtml(why)}">`
    : "";
  const details = why
    ? `<button type="button" data-details aria-expanded="false" aria-controls="details">${escapeHtml(shellWords.showDetails)}</button><pre id="details" hidden>${escapeHtml(why)}</pre>`
    : "";
  // `<` as its escape, so nothing in `why` can close the script.
  const message = JSON.stringify({
    type: "cawco:down",
    down,
    why: why ?? null,
  }).replaceAll("<", "\\u003c");
  const toggle = JSON.stringify([
    shellWords.showDetails,
    shellWords.hideDetails,
  ]).replaceAll("<", "\\u003c");
  const comesBack = request?.method === "GET" && COMES_BACK.has(down);
  // Try again loads the page afresh; Show details opens the machine's words under the actions, its label turning to Hide details.
  const script = `<script>document.querySelector("[data-again]").addEventListener("click",()=>{try{sessionStorage.removeItem("${LOADS_KEY}")}catch{}location.reload()});const d=document.querySelector("[data-details]");if(d){const w=${toggle},p=document.getElementById("details");d.addEventListener("click",()=>{const o=p.hidden;p.hidden=!o;d.setAttribute("aria-expanded",String(o));d.textContent=w[o?1:0]})}if(window.parent!==window)window.parent.postMessage(${message},"*")${comesBack ? comesBackScript() : ""}</script>`;
  // A closed preview read in an agent's browser names the call that opens it.
  const agents =
    down === "closed"
      ? gatedLineScript("[data-slot=empty] p", GATED_PAGE_WORDS.closed)
      : "";
  return ownPage({
    acts: `<div data-box><button type="button" data-again>${escapeHtml(commonWords.tryAgain)}</button>${details}</div>`,
    mark: down === "gone" ? "gone" : "alert",
    marked: ` data-down="${down}" role="alert"`,
    meta: `<meta name="${PREVIEW_DOWN_META}" content="${down}">${said}`,
    scripts: `${agents}${script}`,
    title,
    words,
  });
}
