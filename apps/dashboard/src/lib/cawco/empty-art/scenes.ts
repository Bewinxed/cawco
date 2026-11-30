/**
 * The empty states' pictures, in CawCo's own two marks: a picture of what
 * is missing in the dot-matrix language the agent marks, live dots and
 * spinner speak (scripts/lib/dot-matrix/language.ts: square LEDs on a
 * grid, lit at its levels, the rest unlit at the ink's `--dot-off`), with
 * Caw beside it in the still of the status that says the same thing
 * (assets/mascot/README.md, Contract). Each way of drawing them (flat,
 * isometric: the kit's dot-tile and dot-slab) reads the same bitmaps, so
 * only the drawing differs.
 */
import type { CawFile } from "#lib/cawco/home/Caw.svelte";

export type ArtScene = "machines" | "review" | "sessions";

export interface ArtScenes {
  /** Caw's still: the status whose drawing says what the empty says. */
  caw: CawFile;
  /** Its picture, 12 dots square, one string a row (ui/empty/art/dots.ts). */
  rows: readonly string[];
}

export const SCENES: Record<ArtScene, ArtScenes> = {
  /* No machine has joined yet: an empty rack, its three bays dark, its
     cable loose with the plug lit coral; Caw reaching out, his
     reconnecting drawing. */
  machines: {
    caw: "reconnecting",
    rows: [
      "..########..",
      "..#------#..",
      "..#......#..",
      "..#------#..",
      "..#......#..",
      "..#------#..",
      "..#......#..",
      "..########..",
      ".....#......",
      ".....#......",
      ".....###@@..",
      "............",
    ],
  },
  /* No task waits in review: an empty tray, a coral check over it for the
     checks a task passes to land there; Caw at attention, his ready
     drawing. */
  review: {
    caw: "ready",
    rows: [
      "............",
      ".........@..",
      "........@...",
      "...@...@....",
      "....@.@.....",
      ".....@......",
      "............",
      "#..........#",
      "#..........#",
      "#-........-#",
      ".##########.",
    ],
  },
  /* No session is running: a blank terminal, its cursor lit coral; Caw
     asleep, the drawing he shows when nothing is going on anywhere. */
  sessions: {
    caw: "sleeping",
    rows: [
      "............",
      "############",
      "#-.-.-.....#",
      "############",
      "#..........#",
      "#.@@.......#",
      "#..........#",
      "#..........#",
      "#..........#",
      "############",
      "............",
      "............",
    ],
  },
};
