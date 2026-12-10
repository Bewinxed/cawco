/**
 * The tab's icon says whether the operator is needed, since it is what they
 * see of CawCo while another tab is in front (favicon.now/guides/
 * animated-favicon: "Short-lived progress, recording, or urgent-state
 * indicators can be useful when the tab is backgrounded"). It is a rounded
 * butter tile, and it moves only for what the operator has to look at
 * (owner: "it shouldn't animate if there's nothing the USER has to pay
 * attention to"):
 *
 * - something needs the operator (the home's Needs you): Caw waves a wing at
 *   them beside his head (owner: "like hey pay attention"), the one state
 *   that moves;
 * - else something is working: the plain CawCo icon, still (owner: "just
 *   have the plain cawco favicon for when the sessions are working");
 * - else Caw's head asleep, still: the icon the page is served with.
 *
 * Every picture is drawn ahead from Caw's own files by `bun run tab-icon`,
 * so the page draws nothing and loads no Rive for its icon. A still runs
 * nothing at all: no clock, no canvas ("always restore the canonical
 * favicon", same guide). Under Reduced Motion every state is its still.
 *
 * Moving is swapping the icon's href between the wave's drawings ("JavaScript
 * can swap icon URLs", same guide; css-tricks.com/the-making-of-an-animated-
 * favicon assigns a PNG data URL as the href), 12 times a second: the pace
 * his loops are held at, on twos, so no drawing of his is skipped and none is
 * shown twice ("Keep frames and updates infrequent"). Each beat shows the
 * drawing the time gone by asks for, so he keeps his pace however late a beat
 * lands (css-tricks, same page: "detect how much time has actually passed
 * between each frame").
 *
 * He waves only where his icon can be seen: while the tab is in the
 * background, or in front in a browser that draws its tabs' icons beside the
 * page. A phone's browser shows no tab icon over the page in front, and an
 * installed app none at all (owner: "there's no place on the phone to even
 * view a tab icon"), so there his still stands and no clock runs.
 */
import type { CawStatus } from "@cawco/core/project-conversation";
import { untrack } from "svelte";
import { MediaQuery } from "svelte/reactivity";
import needsYouStill from "#lib/assets/brand/tab-icon-needs-you.png";
import needsYouWave from "#lib/assets/brand/tab-icon-needs-you-wave.png";
import sleepingStill from "#lib/assets/brand/tab-icon-sleeping.png";
import workingStill from "#lib/assets/brand/tab-icon-working.png";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";
import { home } from "../home/home-state.svelte";
import { pageVisible } from "../page-visible.svelte";
// The clock's script is in the page (a blob made from it), never fetched as
// Caw starts to wave (house/no-deferred-load).
import Ticker from "./ticker.ts?worker&inline";

/** Drawings a second: Caw's loops are held on twos of 24. */
const PACE = 12;

/** What the fleet is doing, as the icon tells it. */
type Doing = Extract<CawStatus, "needs-you" | "working" | "sleeping">;

/** Each state's still. */
const STILL: Record<Doing, string> = {
  "needs-you": needsYouStill,
  working: workingStill,
  sleeping: sleepingStill,
};

/**
 * A page in front with its tab's icon in view: a pointer that hovers (a
 * desk's browser, its tab strip beside the page) in a browser's tab, not an
 * installed app's window.
 */
const iconBesidePage = new MediaQuery(
  "(hover: hover) and (pointer: fine) and (display-mode: browser)"
);

/** Whether the tab's icon can be seen now. */
function iconSeen(): boolean {
  return !pageVisible.current || iconBesidePage.current;
}

/** The icon every page is served with: nothing going on. */
export const RESTING_TAB_ICON = sleepingStill;

function doing(): Doing {
  if (home.needs.length > 0) {
    return "needs-you";
  }
  return home.working.length > 0 ? "working" : "sleeping";
}

/**
 * The wave's drawings, each a PNG data URL: its strip of square drawings cut
 * up once, the first time something needs the operator.
 */
let wave: Promise<string[]> | undefined;
function waveDrawings(): Promise<string[]> {
  wave ??= (async () => {
    const strip = new Image();
    strip.src = needsYouWave;
    await strip.decode();
    const side = strip.height;
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("The tab icon has no 2D canvas");
    }
    return Array.from({ length: strip.width / side }, (_, i) => {
      context.clearRect(0, 0, side, side);
      context.drawImage(strip, -i * side, 0);
      return canvas.toDataURL("image/png");
    });
  })();
  // A strip that did not load is asked for again next time.
  wave.catch(() => {
    wave = undefined;
  });
  return wave;
}

/**
 * Makes the page's `<link rel="icon">` (app.html's) follow the fleet. Run in an
 * effect; returns its teardown.
 */
export function tabIcon(link: HTMLLinkElement) {
  let asked = 0;
  let clock: Worker | undefined;

  // The home's lists move often; the icon hears only a change of state.
  const status = $derived(doing());

  /** Shows a state's still, and with it stops his wave. */
  function still(state: Doing) {
    asked += 1;
    clock?.terminate();
    clock = undefined;
    link.href = STILL[state];
  }

  /** Waves on a worker's clock; his still stands until the strip is in. */
  async function hail() {
    still("needs-you");
    const mine = asked;
    const drawings = await waveDrawings();
    if (mine !== asked) {
      return;
    }
    const began = performance.now();
    let beat = -1;
    clock = new Ticker();
    clock.addEventListener("message", () => {
      const now =
        Math.floor(((performance.now() - began) / 1000) * PACE) %
        drawings.length;
      // Beats that queued behind a busy page are one drawing, not a burst.
      if (now === beat) {
        return;
      }
      beat = now;
      link.href = drawings[beat];
    });
    clock.postMessage(1000 / PACE);
  }

  $effect(() => {
    const state = status;
    if (state === "needs-you" && motionOk.current && iconSeen()) {
      untrack(() => {
        hail().catch((error: unknown) => {
          console.error("[cawco] the tab icon did not move:", error);
        });
      });
      return;
    }
    untrack(() => still(state));
  });

  return () => still("sleeping");
}
