/**
 * Writes `packages/core/src/house-faces.json`: what each house face draws (core house-faces.ts),
 * and `packages/core/src/label-advances.json`: each font set's sans face's
 * advances, kerning and cap height at the label weight, for a label's width
 * read before it is drawn (core label-width.ts),
 * read with fontkit from the woff2 pieces every surface serves, which is
 * what a browser takes from them, with each file's own version string.
 * Fails when the pieces don't hold the whole file: a code point of the file
 * in no piece, one other than a combining mark in two, a piece whose
 * `unicode-range` is not what it holds, a piece without the face's `wght`
 * axis, or a glyph text can reach in the whole file (HarfBuzz's closure of
 * every code point it holds, through every layout feature the face keeps:
 * all of the sans face's) that no piece holds; when a face's declared axis is not
 * its file's; and when a piece's axis is not the weight range it serves.
 * Beside it, each face's local fallback, sized to the face by Capsize's
 * `createFontStack` from the face's own file (`@capsizecss/unpack`) and the
 * local face's published metrics (`@capsizecss/metrics`), and the pieces a
 * decision page preloads: the latin pieces of the faces its first paint sets.
 *
 *   bun scripts/house-faces.ts          write it
 *   bun scripts/house-faces.ts --check  fail when it is stale
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createFontStack } from "@capsizecss/core";
import arial from "@capsizecss/metrics/arial";
import courierNew from "@capsizecss/metrics/courierNew";
import { fromBuffer } from "@capsizecss/unpack";
import { create, type Font } from "fontkit";
import subsetFont from "subset-font";
import { FONT_SETS, HOUSE_SET } from "../packages/core/src/font-sets";
import {
  centredLines,
  cutHouseFaces,
  type FaceCoverage,
  type FaceFallback,
  type FacePiece,
  FIRST_PAINT_ROLES,
  featuresOf,
  type HouseCoverage,
  heldBy,
  houseFacePieces,
  isMark,
  type ProductRole,
  pairsOf,
  readHouseFaces,
  subsetOptions,
} from "../packages/core/src/house-faces";
import type {
  LabelAdvances,
  LabelFaces,
} from "../packages/core/src/label-width";
import { formatText, formattedAlike } from "./fmt";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = [
  "packages/core/",
  "assets/",
  "apps/dashboard/src/house-faces/",
];

const OUT = new URL("../packages/core/src/house-faces.json", import.meta.url)
  .pathname;
const ADVANCES_OUT = new URL(
  "../packages/core/src/label-advances.json",
  import.meta.url
).pathname;

/** The weight a label is set in (theme.css `--font-weight-medium`, `type-label`). */
const LABEL_WEIGHT = 500;
/** The characters a label's width is read for: printable ASCII, U+0020 on (core label-width.ts `FIRST`). */
const LABEL_CHARS = Array.from({ length: 95 }, (_, at) =>
  String.fromCodePoint(32 + at)
);

/**
 * A set's sans face's advances at the label weight (core label-width.ts):
 * each printable ASCII character's, each pair's kerning, as HarfBuzz-alike
 * layout (fontkit's) sets two characters side by side, and its cap height
 * (OS/2 `sCapHeight`, what CSS's `cap` unit reads); in the face's units.
 * An advance keeps its hundredths: a browser that sets glyphs at whole
 * pixels rounds it to whole units first (core label-width.ts
 * `wholeAdvance`), and a tenth could round it to the other unit. Pairs that
 * kern alike are kept together, as one string of pairs.
 */
const labelAdvancesOf = (bytes: Uint8Array): LabelAdvances => {
  // @types/fontkit leaves out getVariation and layout's advanceWidth.
  const font = (
    fontOf(bytes) as unknown as {
      getVariation: (axes: Record<string, number>) => {
        "OS/2": { capHeight: number };
        glyphForCodePoint: (point: number) => { advanceWidth: number };
        layout: (text: string) => { advanceWidth: number };
        unitsPerEm: number;
      };
    }
  ).getVariation({ wght: LABEL_WEIGHT });
  const round = (units: number, to: number) => Math.round(units * to) / to;
  const exact = (char: string) =>
    font.glyphForCodePoint(char.codePointAt(0) ?? 0).advanceWidth;
  const advance = LABEL_CHARS.map((char) => round(exact(char), 100));
  const kern: Record<string, string> = {};
  for (const first of LABEL_CHARS) {
    for (const second of LABEL_CHARS) {
      const by = round(
        font.layout(first + second).advanceWidth - exact(first) - exact(second),
        10
      );
      if (by !== 0) {
        kern[by] = (kern[by] ?? "") + first + second;
      }
    }
  }
  return {
    em: font.unitsPerEm,
    weight: LABEL_WEIGHT,
    cap: font["OS/2"].capHeight,
    advance,
    kern,
  };
};

const fail = (line: string): never => {
  console.error(`house faces: ${line}`);
  process.exit(1);
};

const fontOf = (bytes: Uint8Array): Font => create(Buffer.from(bytes)) as Font;

const LOCAL_METRICS = { arial, courierNew } as const;
const CAMEL = /[A-Z]/gu;

/**
 * `face`'s local fallback: Capsize's font stack of the face (its metrics
 * read from its own file, named as the page names it) over the local face,
 * its one fallback rule's descriptors in CSS's own names, the faces drawn
 * to the local face's metrics added to its `src`.
 */
async function fallbackOf(
  face: ReturnType<typeof readHouseFaces>[number]
): Promise<FaceFallback> {
  const read = await fromBuffer(Buffer.from(face.bytes));
  // The face as its rules draw it: its line box centred on its capitals
  // (core `centredLines`), so the fallback lays out the lines it will.
  const lines =
    face.role === "wordmark"
      ? null
      : centredLines({
          ascent: read.ascent,
          descent: read.descent,
          capHeight: read.capHeight,
          unitsPerEm: read.unitsPerEm,
        });
  const own = lines
    ? {
        ...read,
        ascent: lines.ascent * read.unitsPerEm,
        descent: -lines.descent * read.unitsPerEm,
        lineGap: 0,
      }
    : read;
  const { fontFaces } = createFontStack(
    [{ ...own, familyName: face.family }, LOCAL_METRICS[face.fallback.metrics]],
    { fontFaceFormat: "styleObject" }
  );
  const rule = fontFaces[0]?.["@font-face"];
  if (!rule) {
    return fail(`Capsize made no fallback rule for ${face.family}.`);
  }
  const { fontFamily, src, ...overrides } = rule as Record<string, string>;
  return {
    family: String(fontFamily).replaceAll('"', ""),
    descriptors: {
      src: [src, ...face.fallback.alike.map((name) => `local('${name}')`)].join(
        ", "
      ),
      // Capsize leaves a zero line gap and a 100% size unsaid; the data file
      // says them, so
      // every fallback's descriptors have one shape.
      "line-gap-override": "0%",
      "size-adjust": "100%",
      ...Object.fromEntries(
        Object.entries(overrides).map(([name, value]) => [
          name.replace(CAMEL, (letter) => `-${letter.toLowerCase()}`),
          String(value),
        ])
      ),
    },
  };
}

/** Each glyph's name in `font`. */
const glyphNames = (font: Font): Set<string> => {
  const names = new Set<string>();
  for (let id = 0; id < font.numGlyphs; id += 1) {
    names.add(font.getGlyph(id).name);
  }
  return names;
};

const axisOf = (font: Font): string => {
  const axis = font.variationAxes.wght;
  return axis ? `${axis.min} ${axis.max}` : "missing";
};

const piecesOf = (pieces: FacePiece[], file: string) =>
  pieces.filter((piece) => piece.file === file);

const [served, named] = await Promise.all([
  houseFacePieces(),
  cutHouseFaces({ glyphNames: true }),
]);

const faces: Partial<Record<ProductRole, FaceCoverage>> = {};
const fallbacks: FaceFallback[] = [];
const preload: string[] = [];
const from: Record<string, string> = {};
const sizes: string[] = [];
const advances: Partial<LabelFaces> = {};
for (const face of readHouseFaces()) {
  const whole = fontOf(face.bytes);
  if (axisOf(whole) !== (face.axis ?? "missing")) {
    fail(
      `${face.file}'s wght axis is ${axisOf(whole)}, not the ${face.axis ?? "none"} house-faces.ts gives it.`
    );
  }
  const drawn = new Map<number, string>();
  const pieces = piecesOf(served, face.file);
  for (const piece of pieces) {
    const font = fontOf(piece.bytes);
    if (axisOf(font) !== (face.axis === null ? "missing" : face.weight)) {
      fail(
        `${face.file}'s ${piece.cut} piece has wght ${axisOf(font)}, not ${face.weight}.`
      );
    }
    const held = heldBy(font);
    if (JSON.stringify(pairsOf(held)) !== JSON.stringify(piece.range)) {
      fail(
        `${face.file}'s ${piece.cut} piece holds other code points than its unicode-range names.`
      );
    }
    for (const point of held) {
      const twice = drawn.get(point);
      if (twice && !isMark(point)) {
        fail(
          `U+${point.toString(16)} stands in ${face.file}'s ${twice} and ${piece.cut} pieces.`
        );
      }
      drawn.set(point, twice ?? piece.cut);
    }
  }
  const missing = heldBy(whole).filter((point) => !drawn.has(point));
  if (missing.length > 0) {
    fail(
      `${face.file}'s pieces leave out ${missing.map((point) => `U+${point.toString(16)}`).join(", ")}.`
    );
  }
  // The same cut with each glyph's name kept, against the whole file cut
  // as one: every glyph text reaches in the file through the features the
  // face keeps stands in a piece, the alternates those features reach
  // included. A glyph nothing reaches (a `.null`) stands in neither.
  const glyphs = new Set(
    piecesOf(named, face.file).flatMap((piece) => [
      ...glyphNames(fontOf(piece.bytes)),
    ])
  );
  const reachedWith = async (keep: string[]) =>
    glyphNames(
      fontOf(
        await subsetFont(
          Buffer.from(face.bytes),
          String.fromCodePoint(...heldBy(whole)),
          subsetOptions(face, keep, true)
        )
      )
    );
  // @types/fontkit leaves out the layout tables fontkit reads.
  const every = featuresOf(whole as Parameters<typeof featuresOf>[0]);
  const reached = await reachedWith(
    every.filter((tag) => !face.leaves.includes(tag))
  );
  const dropped = [...reached].filter((name) => !glyphs.has(name));
  if (dropped.length > 0) {
    fail(
      `${face.file}'s pieces leave out ${dropped.length} glyphs text reaches: ${dropped.join(", ")}.`
    );
  }
  // What the features it leaves out reach alone; the sans face, whose
  // coverage decides what a decision page may say, leaves out none.
  const onlyLeft = [...(await reachedWith(every))].filter(
    (name) => !reached.has(name)
  );
  if (face.role === "sans" && onlyLeft.length > 0) {
    fail(
      `${face.file} leaves out ${face.leaves.join(", ")}, and with them ${onlyLeft.join(", ")}; the sans face keeps every glyph.`
    );
  }
  // A role's coverage is the house set's face's (and the wordmark's): what
  // a decision page, which has no pick, may say. Every family has its
  // fallback, one however many files it is cut from.
  const house = face.set === HOUSE_SET || face.set === null;
  if (house) {
    faces[face.role] = {
      family: face.family,
      ranges: pairsOf(drawn.keys()),
    };
  }
  if (face.set && face.role === "sans") {
    advances[face.set] = labelAdvancesOf(face.bytes);
  }
  if (!fallbacks.some((one) => one.family === `${face.family} Fallback`)) {
    fallbacks.push(await fallbackOf(face));
  }
  if (house && FIRST_PAINT_ROLES.includes(face.role)) {
    // A face's first paint is its latin piece.
    const latin = pieces.find((piece) => piece.cut === "latin");
    if (!latin) {
      fail(`${face.file} has no latin piece for a decision page to preload.`);
    }
    preload.push(latin?.name ?? "");
  }
  // The name table's version string, "Version 2.002" (@types/fontkit says a number).
  from[face.file] = String(whole.version);
  sizes.push(
    `${drawn.size} code points and ${reached.size} of ${whole.numGlyphs} glyphs in ${face.family} ${face.weight}, ${onlyLeft.length} reached only by ${face.leaves.length} features it leaves out (${pieces
      .map((piece) => `${piece.cut} ${piece.bytes.length} B`)
      .join(", ")})`
  );
}
const { sans, mono, wordmark } = faces;
if (!(sans && mono && wordmark)) {
  throw new Error(
    "house faces: the house set's sans and mono and a wordmark face, each once"
  );
}

const coverage: HouseCoverage = {
  faces: { sans, mono, wordmark },
  fallbacks,
  from,
  preload,
};
const missingSans = FONT_SETS.filter((set) => !advances[set]);
if (missingSans.length > 0) {
  throw new Error(
    `house faces: no sans face to read a label's advances from in ${missingSans.join(", ")}`
  );
}
// Formatted as the repository's formatter writes it; the check formats the committed file alike.
const written = [
  {
    path: OUT,
    text: await formatText(OUT, `${JSON.stringify(coverage)}\n`),
  },
  {
    path: ADVANCES_OUT,
    text: await formatText(ADVANCES_OUT, `${JSON.stringify(advances)}\n`),
  },
];

if (process.argv.includes("--check")) {
  for (const { path, text } of written) {
    const kept = (() => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return "";
      }
    })();
    if (!(await formattedAlike(path, kept, text))) {
      fail(`src/${path.split("/").at(-1)} is stale; run \`bun run faces\`.`);
    }
  }
  console.log(
    `house faces: src/house-faces.json and src/label-advances.json are current; ${sizes.join("; ")}.`
  );
} else {
  for (const { path, text } of written) {
    writeFileSync(path, text);
  }
  console.log(
    `house faces: ${sizes.join("; ")}, from ${Object.entries(from)
      .map(([file, version]) => `${file} ${version}`)
      .join(", ")}.`
  );
}
