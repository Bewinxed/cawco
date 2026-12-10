/**
 * The markdown's Mermaid diagrams: Words' own plugin
 * (`@pierre/words/mermaid`, given through `options.plugins.mermaid`) drawing
 * with the Pele this app pins, every diagram type in it, as Diagram.svelte
 * does. Until the house fonts are in, a mermaid fence is code (the host's
 * code snippet).
 *
 * While a fence is open its diagram grows with each whole line, and a
 * line that does not parse keeps the last diagram that did; an open fence
 * with no diagram yet shows nothing. A closed one that does not parse is
 * code (svelte-words hands it to the code snippet).
 *
 * Drawn as Diagram.svelte draws one: links and images off, so a reply
 * reaches no network, the direction as written, and the labels measured in
 * the face and size they are drawn in, the label role's (`type-label`), once
 * the house fonts have loaded. Its colours are the house's (design.css,
 * `[data-markdown="mermaid"]` beside `[data-slot="diagram"]`).
 */
import { fencedBlocks } from "@cawco/core/markdown-code";
import { createMermaidPlugin } from "@pierre/words/mermaid";
import { render } from "pele";
import type { MermaidPlugin } from "svelte-words";
import { fontsReady } from "#lib/platform/fonts-ready.js";

const MERMAID = "mermaid";

/** Whether `source` holds a fence whose language is mermaid (core markdown-code.ts). */
const holdsMermaid = (source: string): boolean =>
  source.includes(MERMAID) &&
  fencedBlocks(source).some((block) => block.lang === MERMAID);

let fonts: Promise<void> | undefined;
let plugin = $state<MermaidPlugin>();

/** The face and size of the label role, read off an unseen element that takes it. */
function labelFont(): { fontFamily: string; fontSize: number } {
  const probe = document.createElement("span");
  probe.className = "type-label";
  probe.hidden = true;
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const font = {
    fontFamily: style.fontFamily,
    fontSize: Number.parseFloat(style.fontSize),
  };
  probe.remove();
  return font;
}

/**
 * The Mermaid plugin for markdown `source`: none until a source holds a
 * mermaid fence and the house fonts are in. Read reactively, so the markdown
 * draws its diagrams once they are.
 */
export function mermaidFor(source: string): MermaidPlugin | undefined {
  if (fonts === undefined && holdsMermaid(source)) {
    fonts = fontsReady().then(() => {
      plugin = createMermaidPlugin(
        { render },
        { links: false, images: false, autoDirection: false, ...labelFont() }
      );
    });
  }
  return plugin;
}
