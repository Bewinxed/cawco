/**
 * Each font set's sheet (core house-faces.ts `FONT_SETS`): its sans's and
 * mono's `@font-face` rules and their pieces, the first paint's inlined
 * (vite.config.ts `houseFaces`), written by scripts/house-faces.ts. The page
 * links the one its set uses (app.html `cawco-face-sheet`, the server's from
 * the person's pick), so a person on one set never fetches another's faces;
 * and the faces app.html asks for before the first layout.
 */
import { type FontSet, KEYS_FAMILY, SET_FAMILY } from "@cawco/core/font-sets";
import atkinson from "../../house-faces/atkinson.css?url";
import plex from "../../house-faces/plex.css?url";
import source from "../../house-faces/source.css?url";

export const FACE_SHEETS: Readonly<Record<FontSet, string>> = {
  source,
  plex,
  atkinson,
};

/**
 * The faces the first paint asks for before it lays out, each as
 * `document.fonts.load` takes it: a font, and a character its first piece
 * holds. The set's two (served under one name each, whichever set), its mono
 * at each weight a set keeps a file for (Plex's three; one file answers all
 * of a variable face's), the wordmark's and the keys', and each one's
 * metric-matched fallback, which a character no piece holds is drawn in (a
 * session's hover card's mono asked for the mono's on first hover). A face
 * first asked for later, by a palette's ⌘ or a sidebar's wordmark, arrives in
 * the middle of what opened it, and WebKit restyles the whole document as one
 * does (`Document::fontsNeedUpdate`, bugs.webkit.org 311368). A built page in
 * Chromium lays out nothing again for a late face (measured 2026-12-22, 400
 * rows, 0 "Fonts changed").
 */
export const FIRST_FACES: readonly (readonly [font: string, text: string])[] = [
  [`1em "${SET_FAMILY.sans}"`, " "],
  [`1em "${SET_FAMILY.mono}"`, " "],
  [`500 1em "${SET_FAMILY.mono}"`, " "],
  [`700 1em "${SET_FAMILY.mono}"`, " "],
  ['1em "Nunito Variable"', " "],
  [`1em "${KEYS_FAMILY}"`, "⌘"],
  [`1em "${SET_FAMILY.sans} Fallback"`, " "],
  [`1em "${SET_FAMILY.mono} Fallback"`, " "],
  ['1em "Nunito Variable Fallback"', " "],
];
