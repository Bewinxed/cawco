/**
 * Each font set's sheet (core house-faces.ts `FONT_SETS`): its sans's and
 * mono's `@font-face` rules and their pieces, the first paint's inlined
 * (vite.config.ts `houseFaces`), written by scripts/house-faces.ts. The page
 * links the one its set uses (app.html `cawco-face-sheet`, the server's from
 * the person's pick), so a person on one set never fetches another's faces;
 * and the families app.html asks for before the first layout.
 */
import { type FontSet, SET_FAMILY } from "@cawco/core/font-sets";
import atkinson from "../../house-faces/atkinson.css?url";
import plex from "../../house-faces/plex.css?url";
import source from "../../house-faces/source.css?url";

export const FACE_SHEETS: Readonly<Record<FontSet, string>> = {
  source,
  plex,
  atkinson,
};

/** The families the first paint asks for before it lays out: the set's two (served under one name each, whichever set), and the wordmark's. */
export const FACE_FAMILIES: readonly string[] = [
  SET_FAMILY.sans,
  SET_FAMILY.mono,
  "Nunito Variable",
];
