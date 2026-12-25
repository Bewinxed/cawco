/**
 * The proxy's own page for a hop that did not answer ({@link downPage}),
 * drawn as the dashboard draws every frame's down state (dashboard
 * FrameDown.svelte): an own page (own-page.ts) with Try again, and the
 * machine's own words under Show details. A frame that
 * hears its `cawco:down` draws its own state over it; read in a tab of its
 * own, or in a frame that did not hear it yet, it is that state itself.
 */

import { gatedLineScript } from "@cawco/core/browser-gate";
import {
  PREVIEW_DOWN_META,
  PREVIEW_WHY_META,
  type PreviewDown,
} from "@cawco/core/preview/protocol";
import { GATED_PAGE_WORDS } from "@cawco/core/words/browser";
import { commonWords } from "@cawco/core/words/common";
import { downState } from "@cawco/core/words/preview-down";
import { shellWords } from "@cawco/core/words/shell";
import { escapeHtml, ownPage } from "./own-page";

/**
 * The page for hop `down`: its kind and the machine's words (`why`) in its
 * meta for a reader on no page (core `downOf`), its title from the shared
 * down state (core `downState`), `words` its sentence (the hop's
 * `DOWN_WORDS`, or its sender's own), `why` under Show details, Try again a
 * reload, and both posted to its parent as `cawco:down` for a frame that
 * draws its own state over it. A closed preview read in an agent's browser
 * says the call that opens it in its line (core `GATED_PAGE_WORDS`).
 */
export function downPage(
  down: PreviewDown,
  why: string | undefined,
  words: string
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
  // Try again loads the page afresh; Show details opens the machine's words under the actions, its label turning to Hide details.
  const script = `<script>document.querySelector("[data-again]").addEventListener("click",()=>location.reload());const d=document.querySelector("[data-details]");if(d){const w=${toggle},p=document.getElementById("details");d.addEventListener("click",()=>{const o=p.hidden;p.hidden=!o;d.setAttribute("aria-expanded",String(o));d.textContent=w[o?1:0]})}if(window.parent!==window)window.parent.postMessage(${message},"*")</script>`;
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
