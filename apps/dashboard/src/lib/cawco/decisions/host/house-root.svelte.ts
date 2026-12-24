/**
 * A shadow root the house's own markup stands in on a page whose document
 * isn't the house's (core house-root.ts): a decision page's cards, beside
 * the project's components its options show, and an HTML page's dials. Its
 * host takes none of the page's styles (`all: initial`), the house's sheet
 * stands inside it alone (`cards.css`, hub page-css.ts `shadowSheet`), and
 * the page's own elements take none of it. In it the one element that
 * stands where the dashboard's document root and body stand: named the
 * page's scheme, and dark while the page draws dark, as the dashboard's root
 * is, and carrying what the overlay marks the page's root with
 * ({@link MARKS}). Its rem is the browser's font size ({@link HOUSE_REM}),
 * and script reads the house's tokens off it (motion curves `tokensOn`).
 */
import { keepIn } from "@cawco/core/house-edge";
import { HOUSE_REM, HOUSE_ROOT } from "@cawco/core/house-root";
import { type Component, flushSync, mount } from "svelte";
import { tokensOn } from "#lib/platform/motion/curves.svelte.js";
import { watchEdgeFades } from "#lib/platform/motion/fade-runs.svelte.js";
import HouseRoot from "./HouseRoot.svelte";
import { bridge } from "./page.svelte.js";
import { darkOn, scheme } from "./scheme.svelte.js";

/** The house's sheet for a shadow root, beside this module. */
const SHEET = new URL("cards.css", import.meta.url).href;

/** torph's sheet (the kit's MorphText), which it puts in the document's head as it loads: a shadow root takes a copy. */
const MORPH = "style[data-torph]";

/** What the overlay says of the panel holding the page, on the page's root (preview overlay/page.ts): its head names the page; it draws no scrollbar. */
const MARKS = ["data-cawco-headed", "data-cawco-bare-scroll"];

/** `root` marked as the page's own root is, from now on. */
function markAsPage(root: HTMLElement): void {
  darkOn(root);
  $effect.root(() => {
    $effect(() => {
      root.dataset.theme = scheme.now;
    });
  });
  const page = document.documentElement;
  const mark = () => {
    for (const name of MARKS) {
      root.toggleAttribute(name, page.hasAttribute(name));
    }
  };
  mark();
  flushSync();
  new MutationObserver(mark).observe(page, { attributeFilter: MARKS });
}

/**
 * `content` drawn in a shadow root of `host`'s, `host` styled by `place`
 * alone, once the house's sheet has loaded, so nothing shows unstyled. What
 * is typed in it stays in it (core house-edge.ts). The root is the one the
 * overlay makes, where there is one.
 */
export async function drawInHouse(
  host: HTMLElement,
  place: string,
  content: Component
): Promise<ShadowRoot> {
  host.style.cssText = `all: initial; ${place}`;
  host.style.setProperty(HOUSE_REM, getComputedStyle(host).fontSize);
  const shadow = bridge()?.root(host) ?? host.attachShadow({ mode: "open" });
  keepIn(host);
  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  // It may stand on another origin than the page (hub decision-host.ts `decisionHostFile`), and its rules are read.
  sheet.crossOrigin = "anonymous";
  sheet.href = SHEET;
  await new Promise<void>((done) => {
    sheet.addEventListener("load", () => done(), { once: true });
    sheet.addEventListener("error", () => done(), { once: true });
    shadow.append(sheet);
  });
  const morphs = document.head.querySelector(MORPH);
  if (morphs) {
    shadow.append(morphs.cloneNode(true));
  }
  const root = document.createElement("div");
  root.setAttribute(HOUSE_ROOT, "");
  markAsPage(root);
  shadow.append(root);
  // Before anything mounts: what mounts reads its motion there.
  tokensOn(root);
  mount(HouseRoot, { target: root, props: { content } });
  // Each edge fade stands only on a scroller that runs past its box.
  watchEdgeFades(shadow);
  return shadow;
}
