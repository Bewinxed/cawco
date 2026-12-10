/**
 * What the reader hears and feels as the composer moves: Cuelume's sounds,
 * synthesized live, and web-haptics on a touch screen (the Vibration API on
 * Android; on iOS Safari, which has none, the system tick of a switch it
 * toggles out of sight).
 *
 * Sound is the reader's to turn on (`sound`, off until they do), kept in
 * this browser. Touch has no setting: it only ever answers a finger, on a
 * coarse pointer, where there is a hand to feel it.
 *
 * Both libraries load with the page. Cuelume's audio graph (its context, its
 * noise, its room) is built while idle after the first press or key, when the
 * browser lets audio start, with an inaudible play: built on the first real
 * cue it cost the frame that cue landed in (the wheel's open handler, 4ms
 * with the graph warm, took 76ms cold).
 */

import { detach } from "@cawco/core/detach";
import { play as cue, setEnabled as cueOn } from "cuelume";
import { MediaQuery } from "svelte/reactivity";
import { WebHaptics } from "web-haptics";
import { z } from "zod";
import { readJson, writeJson } from "./storage";

const KEY = "cawco-sound";

/** The reader's sound setting, read once and kept in step with the switch. */
export const sound = $state({ on: readJson(KEY, z.boolean(), false) });

const CAW_LOOP_KEY = "cawco-caw-loop";

/**
 * Whether Caw moves while a project's conversation works: his `working` loop plays
 * (on, as the owner chose), or he holds its still. Kept in this browser.
 */
export const cawLoop = $state({
  on: readJson(CAW_LOOP_KEY, z.boolean(), true),
});

/** Lets Caw move, or hold still, while the project works; here and later. */
export function setCawLoop(on: boolean): void {
  cawLoop.on = on;
  writeJson(CAW_LOOP_KEY, on);
}

cueOn(sound.on);
const haptics = new WebHaptics();
const touch = new MediaQuery("(pointer: coarse)");

/** Turns sound on or off, here and for every later visit. */
export function setSound(on: boolean): void {
  sound.on = on;
  writeJson(KEY, on);
  cueOn(on);
  if (on) {
    warm();
  }
}

/** Builds Cuelume's audio graph off the critical path, inaudibly. */
function warm(): void {
  const idle = window.requestIdleCallback ?? ((run) => setTimeout(run, 0));
  idle(() => {
    if (sound.on) {
      cue("select", { volume: 0.0001 });
    }
  });
}

function firstPress(): void {
  removeEventListener("pointerdown", firstPress, true);
  removeEventListener("keydown", firstPress, true);
  warm();
}

if (typeof window !== "undefined") {
  addEventListener("pointerdown", firstPress, true);
  addEventListener("keydown", firstPress, true);
}

/** Each moment, the sound it plays and the touch it gives. */
const CUES = {
  /** The wheel landing on another entry: a detent, toward older or newer. */
  detent: { sound: "select", touch: "selection" },
  /** A held press bringing the wheel up under the finger. */
  hold: { sound: "open", touch: "medium" },
  open: { sound: "open", touch: null },
  close: { sound: "close", touch: null },
  /** A queued message's words lifted into the composer. */
  take: { sound: "select", touch: "light" },
  /** And given back to their bubble. */
  "give back": { sound: "close", touch: "light" },
} as const;

/**
 * Plays one moment, always subtle: these accompany a gesture, they never
 * announce one. `toward` shapes a detent's pitch, rising toward older.
 */
export function felt(
  moment: keyof typeof CUES,
  toward?: "older" | "newer"
): void {
  const { sound: name, touch: tap } = CUES[moment];
  try {
    cue(name, {
      emphasis: "subtle",
      ...(toward ? { direction: toward === "older" ? "forward" : "back" } : {}),
    });
    if (tap && touch.current) {
      detach(haptics.trigger(tap), "trigger");
    }
  } catch {
    // A cue that cannot play is silence, never a broken gesture.
  }
}
