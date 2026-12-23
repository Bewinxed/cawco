/**
 * The house faces as every CawCo web surface serves them (core
 * house-faces.ts): each face's woff2 pieces, cut from the repository's own
 * font sets' files and Nunito's, and a rule per piece, written into
 * `src/house-faces/` (git-ignored): the wordmark's into `wordmark.css`, which
 * app.css imports, and each font set's into `<set>.css`, which the page links
 * only while that set is in use (lib/fonts/font-set.svelte.ts), so a person
 * on one set never fetches another's.
 * Written only where a file differs, so a dev server's restart reloads
 * nothing.
 *
 * The dashboard inlines its first paint's faces into its stylesheet
 * (vite.config.ts `houseFaces` says why), so each face's latin piece is split
 * (core `firstPaintPieces`): a `first` piece of the characters the
 * dashboard's own text draws in that face, inlined, and the rest of latin
 * by URL, which a page fetches only when it draws one of them (a transcript
 * in French). The text is read here, from the product's words
 * (`packages/core/src/words`) and every source file of the dashboard, never
 * listed by hand, so a new word's character is in the next build's piece:
 * - the sans face: printable ASCII and every character those files hold;
 * - the mono face: printable ASCII and the ellipsis, no more. What the first
 *   screen sets in mono is data (session handles, paths, times, counts),
 *   never the product's words, and that is what it drew on the fleet board:
 *   ASCII and a truncation's `…`. A rarer character in it comes from the
 *   latin piece by URL;
 * - the wordmark face: the text of each element the dashboard sets in it
 *   (the `wordmark` utility), and a space, which `document.fonts.load` asks
 *   for (app.html). None found fails the build: with the class renamed, the
 *   piece held a space alone, and the first sidebar a phone opened fetched
 *   the rest of the face and restyled the page as it came;
 * - the keys' face: its symbols, every one (core `keysPiece`);
 * - the candidate face: nothing. No first paint sets it.
 *
 * Vite writes them as it starts (vite.config.ts `houseFaces`). Whatever
 * reads app.css without Vite (lint's Tailwind design-system checks:
 * specificity-trap, role-order) needs them first, so
 * `bun apps/dashboard/scripts/house-faces.ts` writes them, first in
 * `bun run check`: a fresh checkout has none.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { FONT_SETS } from "@cawco/core/font-sets";
import {
  type FacePiece,
  type FirstPaintText,
  firstPaintPieces,
  houseFaceSheet,
  keysPiece,
} from "@cawco/core/house-faces";

export const FACES_DIR = join(import.meta.dirname, "../src/house-faces");

const SOURCE = join(import.meta.dirname, "../src");
const WORDS = join(import.meta.dirname, "../../../packages/core/src/words");
const TEXT_FILE = /\.(?:svelte|ts|html)$/u;
/** Printable ASCII: every word and path is mostly made of it. */
const ASCII = String.fromCharCode(
  ...Array.from({ length: 0x7f - 0x20 }, (_, at) => 0x20 + at)
);
const PAST_ASCII = /[^ -~]/gu;
/** An element set in the wordmark face (design.css `wordmark`), and the text it holds. */
const WORDMARK = /class="(?:[^"]*\s)?wordmark(?:\s[^"]*)?"[^>]*>([^<]*)</gu;
const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
};
const ENTITY = /&(?:amp|lt|gt|quot);/gu;

/** Every source file under `dir`, the faces' own folder aside. */
const sourcesIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        TEXT_FILE.test(entry.name) &&
        !entry.parentPath.startsWith(FACES_DIR)
    )
    .map((entry) => join(entry.parentPath, entry.name));

/** The characters the dashboard's first paint may draw in each face, read from its sources. */
const firstPaintText = (): FirstPaintText => {
  const texts = [...sourcesIn(WORDS), ...sourcesIn(SOURCE)].map((file) =>
    readFileSync(file, "utf8")
  );
  // Told apart from ASCII by the pattern, never a character at a time: 0.3 s of every start of the dev server.
  const every = [
    ...new Set([
      ...ASCII,
      ...texts.flatMap((text) => text.match(PAST_ASCII) ?? []),
    ]),
  ].join("");
  const wordmark = texts.flatMap((text) =>
    [...text.matchAll(WORDMARK)].map(([, inner = ""]) =>
      inner.replace(ENTITY, (entity) => ENTITIES[entity] ?? entity)
    )
  );
  if (wordmark.join("").trim() === "") {
    throw new Error(
      "house faces: no element in apps/dashboard/src is set in the wordmark face (design.css `wordmark`), so its first-paint piece would hold no letter"
    );
  }
  return {
    sans: every,
    mono: `${ASCII}…`,
    wordmark: ` ${wordmark.join("")}`,
  };
};

/** Writes the faces' sheet and pieces into {@link FACES_DIR}, removing what it no longer holds; answers the pieces. */
export async function writeHouseFaces(): Promise<FacePiece[]> {
  const pieces = await firstPaintPieces(firstPaintText());
  const sheets = await Promise.all(
    [null, ...FONT_SETS].map(async (set) => ({
      name: `${set ?? "wordmark"}.css`,
      ...(await houseFaceSheet("./", { pieces, sets: [set] })),
    }))
  );
  mkdirSync(FACES_DIR, { recursive: true });
  const wanted = new Map<string, string | Uint8Array>(
    sheets.flatMap(({ name, css, files }) => [[name, css], ...files])
  );
  for (const name of readdirSync(FACES_DIR)) {
    if (!wanted.has(name)) {
      rmSync(join(FACES_DIR, name));
    }
  }
  for (const [name, body] of wanted) {
    const path = join(FACES_DIR, name);
    const bytes = typeof body === "string" ? Buffer.from(body) : body;
    if (!(existsSync(path) && readFileSync(path).equals(bytes))) {
      writeFileSync(path, bytes);
    }
  }
  return [...pieces, await keysPiece()];
}

if (import.meta.main) {
  const pieces = await writeHouseFaces();
  console.log(
    `house faces: a sheet per set, the wordmark's, and ${pieces.length} piece(s) in src/house-faces`
  );
}
