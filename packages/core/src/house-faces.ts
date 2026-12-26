/**
 * The house faces every CawCo web surface draws in: a font set's sans for
 * the product's words and titles and its mono for code, paths and IDs, and
 * Nunito for the wordmark. The person picks the set ({@link FONT_SETS}):
 * Source Sans 3 with Source Code Pro, the house's, drawn with no pick; IBM
 * Plex Sans with IBM Plex Mono; or Atkinson Hyperlegible Next with its Mono
 * (the owner's picks on the font-set board, 2026-12-06). A surface with no pick (a decision page,
 * the canvas's chrome) draws in the house set.
 * - Each set's files are Google Fonts' own (github.com/google/fonts, commit
 *   4662aa00aa3c, `ofl/<family>/`), the variable one where the family has
 *   one, upright only (an italic is the browser's slant), each with its
 *   `OFL.txt` in `assets/fonts/<family>/`. IBM Plex Mono has no variable
 *   file, so its Regular, Medium and Bold stand for the code's weights.
 * - Nunito is Nunito 3.602's latin cut (Fontsource's latin subset, as a
 *   TTF), the one the Apple app ships (CawCoDesign's Resources/Fonts).
 * None is patched. Every face keeps its hinting, in Google's files `prep`
 * and `gasp` alone (symmetric smoothing at every size), so Windows and
 * FreeType render small text as they render the rest.
 *
 * - Each face is served as woff2 pieces cut from its file when a surface is
 *   built ({@link houseFaceSheet}): Google Fonts' latin range, its latin-ext
 *   range and everything else the face holds, each piece's `unicode-range`
 *   the code points it holds, so a page fetches only the pieces it draws and
 *   together they hold every character of the file and every glyph text
 *   reaches through the layout features the face keeps (all of the sans
 *   face's that a browser can apply; {@link HouseFace.leaves}). The cut is
 *   HarfBuzz's subsetter (subset-font 2.9.0, which keeps a face's axes
 *   and each face's hinting), the compression Google's woff2
 *   encoder (woff2-encoder 2.0.0), both WebAssembly.
 * - The decision host serves them on every preview origin (decision-host.ts),
 *   the stage host beside the canvas page (agent stage-host/build.ts), the
 *   dashboard from its own build (its vite.config.ts `houseFaces`).
 * - What each face draws is kept as data in `house-faces.json`, read from
 *   the pieces as served. `bun run faces` writes it
 *   (scripts/house-faces.ts), holding the pieces to the whole file;
 *   `bun run faces:check` says when it is stale.
 * - A program's words are drawn in the sans face, so {@link undrawn} reads
 *   them against its coverage; the hub refuses a program with a sign it
 *   lacks (hub decision-program.ts). Writing in a script it lacks is drawn
 *   in the reader's own font.
 * - Each face has a fallback of its own (`<family> Fallback`, next in the
 *   tokens' font stacks): a face every desk and phone has locally, sized and
 *   given the face's ascent, descent and line gap by `size-adjust` and its
 *   kin, so the lines a page lays out before the face arrives are the lines
 *   it lays out after. The faces script computes them with Capsize
 *   (`createFontStack`, capsize.dev) from each face's file and the local
 *   face's published metrics, into `house-faces.json`.
 * - A decision page preloads the latin pieces of the faces its first paint
 *   sets ({@link facePreloads}), named in `house-faces.json` too.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  type FontSet,
  HOUSE_SET,
  KEYS_FAMILY,
  SET_FAMILY,
} from "@cawco/core/font-sets";
import { madeOnce } from "@cawco/core/made-once";
import type { Font, FontCollection } from "fontkit";
import { z } from "zod";
import coverage from "./house-faces.json" with { type: "json" };

/** Which role a face plays: words, code, paths and IDs, or the wordmark. */
export type ProductRole = "sans" | "mono" | "wordmark";

/** The family a served face's rules name: a set's face its role's ({@link SET_FAMILY}), the wordmark its own. */
const servedFamily = (face: { family: string; role: ProductRole }): string =>
  face.role === "wordmark" ? face.family : SET_FAMILY[face.role];

/**
 * The local face a house face falls back to: Capsize's metrics for it
 * (`@capsizecss/metrics/<metrics>`), and the faces drawn to its metrics
 * under other names (`alike`: Liberation's and Croscore's, which Linux has
 * where Arial and Courier New are not), all sized by one set of overrides.
 */
interface LocalFallback {
  alike: readonly string[];
  metrics: "arial" | "courierNew";
}

/** A house face: its family as a page's CSS names it, its file and its weight axis. */
interface HouseFace {
  /**
   * Its file's own `wght` axis as `font-weight` takes it, `300 900`, or
   * null for a file of one weight (no axis); the faces script holds it to
   * the file's.
   */
  axis: string | null;
  /** Where its file is kept: the repository's `assets/fonts/`, or the Apple app's fonts. */
  dir: "assets" | "apple";
  fallback: LocalFallback;
  family: string;
  /** Its file, in the folder `dir` names. */
  file: string;
  /**
   * Whether its pieces keep the file's TrueType hinting (`prep`, `gasp` and
   * each glyph's instructions); without, HarfBuzz drops it (subset-font's
   * `noHinting`, `hb-subset --no-hinting`).
   */
  hinting: boolean;
  /**
   * The layout features its pieces leave out, and with them any glyph only
   * they reach (the faces script counts them; the sans face may leave none).
   */
  leaves: readonly string[];
  role: ProductRole;
  /** The font set it stands in; null for the wordmark, which every set shares. */
  set: FontSet | null;
  /**
   * The `wght` range its pieces keep and its `@font-face` rules declare:
   * {@link axis}, or a narrower range HarfBuzz instances the axis to
   * (subset-font's `variationAxes`), so the pieces carry no variation data
   * for weights no page sets.
   */
  weight: string;
}

/**
 * `aalt` (Access All Alternates) is for a design app's glyph picker: no
 * browser applies it and CSS has no way to ask for it but
 * `font-feature-settings`, which no house stylesheet writes. A face whose
 * `aalt` lists an alternate no other feature reaches keeps it (the sans
 * face keeps every glyph: the faces script holds it to that).
 */
const PICKER_ONLY = ["aalt"] as const;

const ARIAL: LocalFallback = {
  metrics: "arial",
  alike: ["Liberation Sans", "Arimo"],
};

const COURIER: LocalFallback = {
  metrics: "courierNew",
  alike: ["Liberation Mono", "Cousine"],
};

/**
 * Every weight a house surface sets code in: 400 and 500 from the weight
 * tokens, and 700 where a `strong` holds code (Tailwind's preflight sets it
 * `bolder`). No stylesheet sets anything under 400 or over 700.
 */
const CODE_WEIGHTS = "400 700";

/**
 * Source Code Pro's `ccmp` composes a letter of the latin piece with a mark
 * only the latin-ext piece holds (G with a combining tilde), which no piece
 * can draw whole, so its pieces leave `ccmp` out.
 */
const SOURCE_CODE_LEAVES = [...PICKER_ONLY, "ccmp"] as const;

/** A set's face: its role, family, file, the weights it serves and its file's axis (null for a static file). */
const setFace = (
  set: FontSet,
  role: "sans" | "mono",
  family: string,
  file: string,
  axis: string | null,
  weight: string,
  leaves: readonly string[] = role === "sans" ? [] : PICKER_ONLY
): HouseFace => ({
  set,
  role,
  family,
  file,
  dir: "assets",
  hinting: true,
  axis,
  weight,
  leaves,
  fallback: role === "sans" ? ARIAL : COURIER,
});

/** The faces: each font set's, then the wordmark. */
const HOUSE_FACES: readonly HouseFace[] = [
  setFace(
    "source",
    "sans",
    "Source Sans 3",
    "source-sans-3/SourceSans3VF.ttf",
    "200 900",
    "200 900"
  ),
  setFace(
    "source",
    "mono",
    "Source Code Pro",
    "source-code-pro/SourceCodeProVF.ttf",
    "200 900",
    CODE_WEIGHTS,
    SOURCE_CODE_LEAVES
  ),
  setFace(
    "plex",
    "sans",
    "IBM Plex Sans",
    "ibm-plex-sans/IBMPlexSansVF.ttf",
    "100 700",
    "100 700"
  ),
  ...(
    [
      ["IBMPlexMono-Regular.ttf", "400"],
      ["IBMPlexMono-Medium.ttf", "500"],
      ["IBMPlexMono-Bold.ttf", "700"],
    ] as const
  ).map(([file, weight]) =>
    setFace(
      "plex",
      "mono",
      "IBM Plex Mono",
      `ibm-plex-mono/${file}`,
      null,
      weight
    )
  ),
  setFace(
    "atkinson",
    "sans",
    "Atkinson Hyperlegible Next",
    "atkinson-hyperlegible-next/AtkinsonHyperlegibleNextVF.ttf",
    "200 800",
    "200 800"
  ),
  setFace(
    "atkinson",
    "mono",
    "Atkinson Hyperlegible Mono",
    "atkinson-hyperlegible-mono/AtkinsonHyperlegibleMonoVF.ttf",
    "200 800",
    CODE_WEIGHTS
  ),
  {
    set: null,
    role: "wordmark",
    family: "Nunito Variable",
    file: "Nunito.ttf",
    dir: "apple",
    hinting: true,
    axis: "200 1000",
    weight: "200 1000",
    leaves: PICKER_ONLY,
    fallback: ARIAL,
  },
];

/** Where the faces' files are kept: each file's one copy in the repository. */
const FONTS_DIRS: Record<HouseFace["dir"], string> = {
  assets: new URL("../../../assets/fonts/", import.meta.url).pathname,
  apple: new URL(
    "../../../apps/apple/Packages/CawCoKit/Sources/CawCoDesign/Resources/Fonts/",
    import.meta.url
  ).pathname,
};

/** One house face with its file's bytes. */
export interface FaceFile extends HouseFace {
  bytes: Uint8Array<ArrayBuffer>;
}

/** Every face of {@link HOUSE_FACES} with its file; throws when a file is missing, so a move fails the build that reads it. */
export const readHouseFaces = (): FaceFile[] =>
  HOUSE_FACES.map((face) => ({
    ...face,
    bytes: new Uint8Array(readFileSync(join(FONTS_DIRS[face.dir], face.file))),
  }));

/** Code points as `unicode-range` and the pieces read them: inclusive pairs. */
type Ranges = readonly (readonly [number, number])[];

/**
 * How each face is cut, in order: a code point goes to the first cut whose
 * range holds it. Latin and latin-ext are Google Fonts' ranges (the ones
 * Fontsource's subsets carry), so a page in English fetches one piece per
 * face, as it did from Fontsource; the last cut takes everything else. A
 * cut with `marks` also holds every combining mark the face does
 * ({@link isMark}); the latin piece, which the dashboard's first paint
 * carries, holds only the marks Google's range names.
 */
const CUTS: readonly { name: string; range: Ranges; marks: boolean }[] = [
  {
    name: "latin",
    marks: false,
    range: [
      [0x00_00, 0x00_ff],
      [0x01_31, 0x01_31],
      [0x01_52, 0x01_53],
      [0x02_bb, 0x02_bc],
      [0x02_c6, 0x02_c6],
      [0x02_da, 0x02_da],
      [0x02_dc, 0x02_dc],
      [0x03_04, 0x03_04],
      [0x03_08, 0x03_08],
      [0x03_29, 0x03_29],
      [0x20_00, 0x20_6f],
      [0x20_ac, 0x20_ac],
      [0x21_22, 0x21_22],
      [0x21_91, 0x21_91],
      [0x21_93, 0x21_93],
      [0x22_12, 0x22_12],
      [0x22_15, 0x22_15],
      [0xfe_ff, 0xfe_ff],
      [0xff_fd, 0xff_fd],
    ],
  },
  {
    name: "latin-ext",
    marks: true,
    range: [
      [0x01_00, 0x02_ba],
      [0x02_bd, 0x02_c5],
      [0x02_c7, 0x02_cc],
      [0x02_ce, 0x02_d7],
      [0x02_dd, 0x02_ff],
      [0x1d_00, 0x1d_bf],
      [0x1e_00, 0x1e_9f],
      [0x1e_f2, 0x1e_ff],
      [0x20_20, 0x20_20],
      [0x20_a0, 0x20_ab],
      [0x20_ad, 0x20_c0],
      [0x21_13, 0x21_13],
      [0x2c_60, 0x2c_7f],
      [0xa7_20, 0xa7_ff],
    ],
  },
  { name: "more", marks: true, range: [[0, 0x10_ff_ff]] },
];

/** Whether `ranges` hold `point`. */
const holds = (
  ranges: readonly (readonly number[])[],
  point: number
): boolean => ranges.some(([from, to]) => point >= from && point <= to);

/** `points` as inclusive pairs, ascending and apart. */
export const pairsOf = (points: Iterable<number>): [number, number][] => {
  const ranges: [number, number][] = [];
  for (const point of [...new Set(points)].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && last[1] === point - 1) {
      last[1] = point;
    } else {
      ranges.push([point, point]);
    }
  }
  return ranges;
};

/**
 * The code points `font` draws, each once: its cmap's, less any that maps
 * to `.notdef` (a format 4 cmap's closing U+FFFF segment does).
 */
export const heldBy = (font: {
  characterSet: number[];
  hasGlyphForCodePoint: (point: number) => boolean;
}): number[] =>
  [...new Set(font.characterSet)].filter((point) =>
    font.hasGlyphForCodePoint(point)
  );

const MARK = /^\p{M}$/u;

/**
 * Whether `point` is a combining mark. A mark may stand in more than one
 * piece, as Google's latin and latin-ext ranges both hold U+0304, U+0308
 * and U+0329: a browser shapes a letter and its marks in the first piece
 * that holds them all, so a mark in a piece apart from its letter would
 * lose what the two make together (a face whose IJ with an acute is
 * one glyph, reached only from both in one font).
 */
export const isMark = (point: number): boolean =>
  MARK.test(String.fromCodePoint(point));

/**
 * A face's line box centred on its capitals, as shares of the em: the room
 * above the cap height made the room below the baseline, out of the face's
 * own ascent and descent together. The house's mark box stands its words by
 * that (design.css `mark-box`: a line box's middle is its capitals'
 * middle), so every face but the wordmark is drawn so by its rules'
 * `ascent-override` and `descent-override` (Source Sans 3's capitals stood
 * 18 units of 1000 high in its own box, IBM Plex's 26 low, Source Code
 * Pro's 25 low; Atkinson Hyperlegible's already stand centred).
 */
export const centredLines = (font: {
  ascent: number;
  capHeight: number;
  descent: number;
  unitsPerEm: number;
}): { ascent: number; descent: number } => {
  const below = (font.ascent - font.descent - font.capHeight) / 2;
  return {
    ascent: (font.capHeight + below) / font.unitsPerEm,
    descent: below / font.unitsPerEm,
  };
};

/** One piece of a house face as a surface serves it. */
export interface FacePiece extends HouseFace {
  /** Its woff2 bytes. */
  bytes: Uint8Array<ArrayBuffer>;
  /** The cut it is: `latin`, `latin-ext` or `more`; split for a first paint, `first` and `latin`. */
  cut: string;
  /** Its line box centred on its capitals ({@link centredLines}); none for the wordmark, which keeps its own. */
  lines: { ascent: number; descent: number } | null;
  /** Its file's name, its content's hash: `face-<hash>.woff2`, kept for good. */
  name: string;
  /** The code points it holds, its `unicode-range`. */
  range: [number, number][];
}

/**
 * Every face cut into its pieces (see {@link CUTS}), a piece per cut that
 * holds any of the face's code points. `glyphNames` keeps each glyph's name
 * in the pieces, for the faces script to hold their glyphs to the file's;
 * a surface serves them without.
 *
 * The tools are loaded here, never at the module's top: this module stands
 * in the hub's runtime (decision-program.ts reads {@link undrawn}), which
 * cuts nothing; the binary carries every surface's pieces prebuilt and
 * leaves the tools out (scripts/build-binary.ts `external`).
 */
export async function cutHouseFaces(
  options: { glyphNames?: boolean } = {}
): Promise<FacePiece[]> {
  const { create } = await import("fontkit");
  const pieces: FacePiece[] = [];
  for (const face of readHouseFaces()) {
    const file = Buffer.from(face.bytes);
    const font = faceOf(create(file), face.file);
    const held = heldBy(font);
    const lines = face.role === "wordmark" ? null : centredLines(font);
    const keep = featuresOf(font).filter((tag) => !face.leaves.includes(tag));
    const marks = held.filter(isMark);
    const placed = new Set<number>();
    for (const { name: cut, range, marks: allMarks } of CUTS) {
      const own = held.filter(
        (point) => !(placed.has(point) || isMark(point)) && holds(range, point)
      );
      if (own.length === 0) {
        continue;
      }
      for (const point of own) {
        placed.add(point);
      }
      const points = [
        ...own,
        ...marks.filter((point) => allMarks || holds(range, point)),
      ];
      pieces.push(
        await cutPiece(
          face,
          cut,
          points,
          lines,
          subsetOptions(face, keep, options.glyphNames ?? false)
        )
      );
    }
  }
  return pieces;
}

/** Package `name` as `from` resolves it, at its version: read from its manifest above its entry, which its exports may not name (harfbuzzjs's don't). */
const versionAt = (from: NodeJS.Require, name: string): string => {
  for (let dir = dirname(from.resolve(name)); ; dir = dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      const read = JSON.parse(readFileSync(manifest, "utf8"));
      if (read.name === name) {
        return `${name}@${read.version}`;
      }
    }
    if (dirname(dir) === dir) {
      return `${name}@unknown`;
    }
  }
};

/** Each tool a piece is cut with, at its version: what decides its bytes beside the face and its points. */
const cutters = (): string => {
  const here = createRequire(import.meta.url);
  return [
    versionAt(here, "subset-font"),
    versionAt(createRequire(here.resolve("subset-font")), "harfbuzzjs"),
    versionAt(here, "woff2-encoder"),
  ].join(" ");
};

/**
 * `face` cut to `points` as one woff2 piece named for its content, kept by
 * what it is cut from ({@link madeOnce}): compressing the faces took 5.7 s
 * of every start of the dashboard's dev server, a design graph's stage
 * among them, for the same bytes each time.
 */
async function cutPiece(
  face: FaceFile,
  cut: string,
  points: number[],
  lines: FacePiece["lines"],
  options: { targetFormat: "sfnt" }
): Promise<FacePiece> {
  const text = String.fromCodePoint(...points);
  const bytes = await madeOnce(
    "house-faces",
    [cutters(), face.bytes, text, JSON.stringify(options)],
    async () => {
      const [{ default: subsetFont }, { compress }] = await Promise.all([
        import("subset-font"),
        import("woff2-encoder"),
      ]);
      // One at a time: woff2-encoder 2.0.0 can corrupt an output when two
      // compressions run at once (fixed in its 3.0 beta's notes).
      return compress(await subsetFont(Buffer.from(face.bytes), text, options));
    }
  );
  const hash = createHash("sha256").update(bytes).digest("hex");
  return {
    ...face,
    cut,
    lines,
    range: pairsOf(points),
    bytes,
    // @limit measured: 16 hex characters are 64 bits of SHA-256; one name per font file the dashboard ships, so two collide after about 2^32 names
    name: `face-${hash.slice(0, 16)}.woff2`,
  };
}

/** What a surface's first paint draws in each face, as text: every character of it, each once or more. */
export type FirstPaintText = Record<ProductRole, string>;

/**
 * The house pieces with each face's latin piece split in two for a surface
 * that inlines its first paint's faces (the dashboard, vite.config.ts
 * `houseFaces`): a `first` piece of the characters `text` names for the face
 * (with the latin piece's marks, so a letter and its mark still shape
 * together), and a `latin` piece of the rest, fetched by URL only when a
 * page draws one of them. Each keeps the face's whole wght axis and layout
 * features, so the two match every weight alike and the browser picks one
 * by `unicode-range` alone. A face whose text holds none of its latin
 * characters keeps its latin piece whole, fetched by URL.
 */
export async function firstPaintPieces(
  text: FirstPaintText
): Promise<FacePiece[]> {
  const { create } = await import("fontkit");
  const faces = readHouseFaces();
  const pieces: FacePiece[] = [];
  for (const piece of await houseFacePieces()) {
    const face = faces.find((one) => one.file === piece.file);
    if (!face || piece.cut !== "latin") {
      pieces.push(piece);
      continue;
    }
    const wanted = new Set(
      [...text[face.role]].map((char) => char.codePointAt(0))
    );
    const points = piece.range.flatMap(([from, to]) =>
      Array.from({ length: to - from + 1 }, (_, at) => from + at)
    );
    const marks = points.filter(isMark);
    const first = points.filter((point) => !isMark(point) && wanted.has(point));
    const rest = points.filter(
      (point) => !(isMark(point) || wanted.has(point))
    );
    if (first.length === 0 || rest.length === 0) {
      pieces.push(piece);
      continue;
    }
    const font = create(Buffer.from(face.bytes));
    const options = subsetOptions(
      face,
      featuresOf(font).filter((tag) => !face.leaves.includes(tag)),
      false
    );
    pieces.push(
      await cutPiece(face, "first", [...first, ...marks], piece.lines, options)
    );
    pieces.push(
      await cutPiece(face, "latin", [...rest, ...marks], piece.lines, options)
    );
  }
  return pieces;
}

/** A layout table's feature list, as fontkit decodes a face's GSUB or GPOS (null when the face has none). */
const FeatureTable = z
  .object({ featureList: z.array(z.object({ tag: z.string() })) })
  .nullish();

/** The layout tables fontkit decodes on a face, which `@types/fontkit` leaves out of its `Font`. */
const LayoutTables = z.object({ GPOS: FeatureTable, GSUB: FeatureTable });

/** The layout features `font` has, GSUB's and GPOS's. */
export const featuresOf = (font: Font | FontCollection): string[] => {
  const { GPOS, GSUB } = LayoutTables.parse(font);
  return [
    ...new Set(
      [...(GSUB?.featureList ?? []), ...(GPOS?.featureList ?? [])].map(
        (feature) => feature.tag
      )
    ),
  ];
};

/** `font` as the one face its file holds: a house face is a single font, never a collection. */
const faceOf = (font: Font | FontCollection, file: string): Font => {
  if ("fonts" in font) {
    throw new Error(`${file} is a font collection; a house face is one font`);
  }
  return font;
};

/**
 * HarfBuzz's subset options for `face`: its wght axis instanced to the
 * range it serves when that is narrower than its file's, the layout
 * features `keep` (subset-font's default keeps every one), its hinting
 * dropped unless it keeps it ({@link HouseFace.hinting}), and each glyph's
 * name when `glyphNames`. `keepFeatures`, `noHinting`, `glyphNames` and
 * `variationAxes` are subset-font's options its types leave out.
 */
export const subsetOptions = (
  face: Pick<HouseFace, "axis" | "hinting" | "weight">,
  keep: readonly string[],
  glyphNames: boolean
): { targetFormat: "sfnt" } => {
  const [min = 0, max = 0] = face.weight.split(" ").map(Number);
  const options: {
    targetFormat: "sfnt";
    glyphNames: boolean;
    keepFeatures: string[];
    noHinting: boolean;
    variationAxes?: { wght: { min: number; max: number } };
  } = {
    targetFormat: "sfnt",
    glyphNames,
    keepFeatures: [...keep],
    noHinting: !face.hinting,
  };
  if (face.axis !== null && face.weight !== face.axis) {
    options.variationAxes = { wght: { min, max } };
  }
  return options;
};

let served: Promise<FacePiece[]> | undefined;

/** The pieces every surface serves, cut once per process; a failure clears the slot so the next call retries. */
export const houseFacePieces = (): Promise<FacePiece[]> => {
  served ??= cutHouseFaces().catch((error: unknown) => {
    served = undefined;
    throw error;
  });
  return served;
};

/** Code point pairs as `unicode-range` writes them: `U+0-FF, U+131`. */
const unicodeRange = (ranges: [number, number][]): string =>
  ranges
    .map(([from, to]) => {
      const hex = (point: number) => point.toString(16).toUpperCase();
      return from === to ? `U+${hex(from)}` : `U+${hex(from)}-${hex(to)}`;
    })
    .join(", ");

/** A piece's `@font-face` rule, its file at `url`, under the family it is served as ({@link servedFamily}) or `family`. */
const faceRule = (
  piece: FacePiece,
  url: string,
  family = servedFamily(piece)
): string =>
  `@font-face {
  font-family: '${family}';
  font-display: swap;
  font-weight: ${piece.weight};
  src: url(${url}) format('woff2');
  unicode-range: ${unicodeRange(piece.range)};${
    piece.lines
      ? `
  ascent-override: ${percent(piece.lines.ascent)};
  descent-override: ${percent(piece.lines.descent)};
  line-gap-override: 0%;`
      : ""
  }
}`;

/**
 * The symbols a key is drawn with (ui/kbd keys.ts), in {@link KEYS_FAMILY}:
 * ⌘ ⇧ ⌥ ⌃ ⌫ ⌦ and the four arrows, the house sans's own glyphs.
 */
const KEY_SYMBOLS: Ranges = [
  [0x21_90, 0x21_93],
  [0x21_e7, 0x21_e7],
  [0x23_03, 0x23_03],
  [0x23_18, 0x23_18],
  [0x23_25, 0x23_26],
  [0x23_2b, 0x23_2b],
];

let keysCut: Promise<FacePiece> | undefined;

/**
 * The keys' face: one piece of the house sans holding the key symbols
 * alone, cut once per process as {@link houseFacePieces} are. Every other
 * character falls through to the set's own sans (theme.css `--font-keys`).
 * A first paint's (`first`), small enough to stand in the sheet: read from
 * the house sans's own pieces, the first key a page drew fetched all the
 * face holds beyond latin for eight glyphs, and WebKit restyles the whole
 * document as a face arrives (`Document::fontsNeedUpdate`).
 */
export const keysPiece = (): Promise<FacePiece> => {
  keysCut ??= cutKeys().catch((error: unknown) => {
    keysCut = undefined;
    throw error;
  });
  return keysCut;
};

async function cutKeys(): Promise<FacePiece> {
  const { create } = await import("fontkit");
  const face = readHouseFaces().find(
    (one) => one.set === HOUSE_SET && one.role === "sans"
  );
  if (!face) {
    throw new Error("house faces: the house set has no sans face");
  }
  const font = faceOf(create(Buffer.from(face.bytes)), face.file);
  const points = heldBy(font).filter((point) => holds(KEY_SYMBOLS, point));
  const keep = featuresOf(font).filter((tag) => !face.leaves.includes(tag));
  return cutPiece(
    face,
    "first",
    points,
    centredLines(font),
    subsetOptions(face, keep, false)
  );
}

/** A share of the em as a descriptor's percentage, to a hundredth of a unit of 1000. */
function percent(share: number): string {
  return `${Number((share * 100).toFixed(3))}%`;
}

/** A face's fallback rule ({@link FaceFallback}) under `family`: its local faces, sized to the face. */
const fallbackRule = (fallback: FaceFallback, family: string): string =>
  `@font-face {
  font-family: '${family}';
${Object.entries(fallback.descriptors)
  .map(([name, value]) => `  ${name}: ${value};`)
  .join("\n")}
}`;

/**
 * The house faces as a surface serves them: a rule per piece, its file at
 * `<at><name>`, then each face's fallback rule; and each piece's file by its
 * name; `pieces` when the surface cuts its own ({@link firstPaintPieces}).
 */
export async function houseFaceSheet(
  at: string,
  options: {
    pieces?: FacePiece[];
    sets?: readonly (FontSet | null)[];
  } = {}
): Promise<{
  css: string;
  files: [name: string, bytes: Uint8Array<ArrayBuffer>][];
}> {
  const sets = options.sets ?? [HOUSE_SET, null];
  const pieces = options.pieces ?? (await houseFacePieces());
  const sheet = pieces.filter((piece) => sets.includes(piece.set));
  // The key symbols' face, which every set shares, stands with the wordmark's.
  const keys = sets.includes(null) ? [await keysPiece()] : [];
  // Each face's fallback once, named after the family its face is served as.
  const fallbackAs = new Map(
    sheet.map((piece) => [
      `${piece.family} Fallback`,
      `${servedFamily(piece)} Fallback`,
    ])
  );
  return {
    css: `${[
      ...sheet.map((piece) => faceRule(piece, `${at}${piece.name}`)),
      ...keys.map((piece) =>
        faceRule(piece, `${at}${piece.name}`, KEYS_FAMILY)
      ),
      ...COVERAGE.fallbacks.flatMap((fallback) => {
        const family = fallbackAs.get(fallback.family);
        return family ? [fallbackRule(fallback, family)] : [];
      }),
    ].join("\n")}\n`,
    files: [...sheet, ...keys].map((piece) => [piece.name, piece.bytes]),
  };
}

/** What one face draws, as the data file keeps it. */
export interface FaceCoverage {
  family: string;
  /** Inclusive code point pairs, ascending and apart. */
  ranges: number[][];
}

/**
 * A face's fallback as the data file keeps it: its family (`<face> Fallback`,
 * as the tokens' font stacks name it) and its `@font-face` descriptors, `src`
 * its local faces, then the overrides that size them to the face.
 */
export interface FaceFallback {
  descriptors: Record<string, string>;
  family: string;
}

/**
 * The data file's shape: the house set's and the wordmark's coverage by
 * role, each family's fallback, each file's own version string, and the
 * pieces a decision page preloads: the latin pieces of the faces its first
 * paint sets (the house set's sans and mono, as a decision page loads
 * them).
 */
export interface HouseCoverage {
  /** The house set's and the wordmark's coverage by role: what a decision page, which has no pick, may say. */
  faces: Record<ProductRole, FaceCoverage>;
  /** Each family's fallback, one a family. */
  fallbacks: FaceFallback[];
  from: Record<string, string>;
  preload: string[];
}

/** The faces whose latin pieces a decision page's first paint sets. */
export const FIRST_PAINT_ROLES: readonly ProductRole[] = ["sans", "mono"];

const COVERAGE: HouseCoverage = coverage;

/** Line breaks and tabs, which lay out rather than draw, and code points a browser draws nothing for (Unicode's Default_Ignorable_Code_Point: a joiner, a variation selector). */
const LAYOUT_ONLY = /[\t\n\r]|\p{Default_Ignorable_Code_Point}/u;

/**
 * A decision page's preloads, at `at` (the pieces' path on its origin): the
 * pieces its first paint sets ({@link HouseCoverage.preload}), fetched as the
 * page's head is read rather than once its sheet is applied and its text laid
 * out. Fonts are fetched in CORS mode, so each says `crossorigin` to be the
 * fetch the face's rule makes.
 */
export const facePreloads = (at: string): string =>
  COVERAGE.preload
    .map(
      (name) =>
        `<link rel="preload" href="${at}${name}" as="font" type="font/woff2" crossorigin>`
    )
    .join("");

/** The sans face's family name, as a page's CSS names it. */
export const SANS_FAMILY = COVERAGE.faces.sans.family;

/**
 * A character of somebody's writing: a letter, a mark that sits on one, a
 * decimal digit, punctuation, or anything else Unicode gives a script of its
 * own (Tamil's ௰, Arabic's ۩); and the full-width forms an East Asian
 * keyboard types (～, ＋), which Unicode counts as no script's. One the face
 * lacks is drawn in the reader's own font, as every other surface draws it.
 */
const WRITING =
  /[\p{L}\p{Mn}\p{Mc}\p{Nd}\p{P}\uFF01-\uFF5E\uFFE0-\uFFE6]|[^\p{Script=Common}\p{Script=Inherited}\p{Script=Unknown}]/u;

/** A sign whatever its category says: an emoji or pictograph, or a dingbat (whose brackets are punctuation). */
const SIGN = /[\p{Extended_Pictographic}\u2700-\u27BF]/u;

/**
 * The signs of `text` the sans face can't draw, each once, in the order they
 * first stand: what would show as an empty box or in a foreign look where a
 * word or an icon belongs (an emoji, a pictograph, a dingbat, an arrow, box
 * drawing). Writing in any script is never one.
 */
export const undrawn = (text: string): string[] => [
  ...new Set(
    [...text].filter(
      (char) =>
        !(
          LAYOUT_ONLY.test(char) ||
          holds(COVERAGE.faces.sans.ranges, char.codePointAt(0) ?? 0) ||
          (WRITING.test(char) && !SIGN.test(char))
        )
    )
  ),
];

/** A character as a person reads it in a fault: itself and its code point, `⎘ (U+2398)`. */
export const named = (char: string): string =>
  `${char} (U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")})`;
