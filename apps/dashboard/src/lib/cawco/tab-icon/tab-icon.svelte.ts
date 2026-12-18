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
 * so the page loads no Rive for its icon. A still runs nothing at all: no
 * clock, no canvas ("always restore the canonical favicon", same guide).
 * Under Reduced Motion every state is its still.
 *
 * Moving is swapping the icon's href between the wave's drawings ("JavaScript
 * can swap icon URLs", same guide; css-tricks.com/the-making-of-an-animated-
 * favicon assigns a PNG data URL as the href), 12 times a second: the pace
 * his loops are held at, on twos, so no drawing of his is skipped and none is
 * shown twice ("Keep frames and updates infrequent"). A worker (wave.ts) cuts
 * the drawings and keeps the beat, so the page's main thread does no more for
 * the icon than set its href: cutting the strip there took a 30 ms task at 4×
 * CPU, on the main thread, each time something began to need the operator.
 *
 * He waves only while the tab is in the background, where the icon is what
 * the operator sees of CawCo. With the page in front, the page says what
 * needs them (the bar's Needs you), so his still stands and no clock runs:
 * waving there, each drawing's href was set on the page's main thread
 * twelve times a second while the operator worked in it (111ms of a minute
 * in the side pane, the owner's trace of nightly 9611). A phone's browser
 * shows no tab icon over the page in front, and an installed app none at
 * all (owner: "there's no place on the phone to even view a tab icon").
 *
 * WebKit draws no tab icon set after the page loaded (Safari keeps the one
 * it read at load), so there the icon is left as served and nothing runs.
 * WebKit names its vendor so on every port (motion/held-steps
 * `easesOnCompositor`).
 */
import type { CawStatus } from "@cawco/core/project-conversation";
import { untrack } from "svelte";
import needsYouStill from "#lib/assets/brand/tab-icon-needs-you.png";
import needsYouWave from "#lib/assets/brand/tab-icon-needs-you-wave.png";
import sleepingStill from "#lib/assets/brand/tab-icon-sleeping.png";
import workingStill from "#lib/assets/brand/tab-icon-working.png";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";
import { home } from "../home/home-state.svelte";
import { pageVisible } from "../page-visible.svelte";
import type { WaveAsk } from "./wave.ts";
import Wave from "./wave.ts?worker";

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

/** Whether this browser draws a tab icon set after the page loaded: every one but WebKit. */
const iconFollows = (): boolean => navigator.vendor !== "Apple Computer, Inc.";

/** The icon every page is served with: nothing going on. */
export const RESTING_TAB_ICON = sleepingStill;

function doing(): Doing {
  if (home.needs.length > 0) {
    return "needs-you";
  }
  return home.working.length > 0 ? "working" : "sleeping";
}

/**
 * Makes the page's `<link rel="icon">` (app.html's) follow the fleet. Run in an
 * effect; returns its teardown.
 */
export function tabIcon(link: HTMLLinkElement): (() => void) | undefined {
  if (!iconFollows()) {
    return;
  }
  let clock: Worker | undefined;

  // The home's lists move often; the icon hears only a change of state.
  const status = $derived(doing());

  /** Shows a state's still, and with it stops his wave. */
  function still(state: Doing) {
    clock?.terminate();
    clock = undefined;
    link.href = STILL[state];
  }

  /** Waves on a worker; his still stands until its first drawing is in. */
  function hail() {
    still("needs-you");
    const wave = new Wave();
    clock = wave;
    // A drawing already on its way when the wave was stopped is not shown.
    wave.addEventListener("message", (event: MessageEvent<string>) => {
      if (clock === wave) {
        link.href = event.data;
      }
    });
    wave.addEventListener("error", (event) => {
      console.error("[cawco] the tab icon did not move:", event.message);
    });
    const ask: WaveAsk = {
      strip: new URL(needsYouWave, document.baseURI).href,
      pace: PACE,
    };
    wave.postMessage(ask);
  }

  $effect(() => {
    const state = status;
    const waving =
      state === "needs-you" && motionOk.current && !pageVisible.current;
    untrack(() => (waving ? hail() : still(state)));
  });

  return () => still("sleeping");
}
