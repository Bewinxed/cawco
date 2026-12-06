/**
 * The house faces every CawCo web surface draws in: Timeless Sans for the
 * product, its words and its titles alike, Fragment Mono for code, paths
 * and IDs (the owner's picks on the reference layout, 2026-12-04, moving
 * the house off Geist), and Nunito for the wordmark: the dashboard, the
 * canvas's chrome and every decision page, each from the same files and the
 * same rules.
 * - Timeless Sans is Timeless Type Family 1.094's variable file, the
 *   owner's licensed download (2026-11-30), its Grotesk style (the STYL
 *   axis at its default, 0). Its licence lets an app embed the fonts with
 *   its LICENSE.pdf beside them and forbids modifying them, so the file is
 *   kept in the repository's `assets/fonts/timeless/` as the foundry made
 *   it and served whole ({@link HouseFace.whole}): no piece is cut from it,
 *   and its licence is served beside it on every surface.
 * - Fragment Mono ships one weight, so its file is the static
 *   `FragmentMono-Regular.ttf` from Google Fonts' own repository
 *   (google/fonts `ofl/fragmentmono`, commit 8db5a9256b34, SHA-256
 *   0fe011f425873c2e0fc73a189e394e340ad48d2b9a99a576bdeec75cee000460), kept
 *   as `FragmentMono.ttf` with its licence (`FragmentMono-OFL.txt`).
 * - Nunito is Nunito 3.602's latin cut (Fontsource's latin subset, as a
 *   TTF), the one the Apple app ships (CawCoDesign's Resources/Fonts).
 * None is patched. The product's faces are upright only: an italic is the
 * browser's slant.
 * - The candidates, each OFL with its `OFL.txt` beside it, set by the design
 *   board's font-set directions and by no product token: the free sets for
 *   a dense interface (project assets a78780bf/font-pairs-free.md). Each is
 *   Google Fonts' own file (github.com/google/fonts, commit 4662aa00aa3c,
 *   `ofl/<family>/`), the variable one where the family has one, upright
 *   only (an italic is the browser's slant, as for the product's faces):
 *   IBM Plex Sans and IBM Plex Mono (its Regular), Source Sans 3, Source
 *   Code Pro, Red Hat Text, Red Hat Mono, Rubik, Roboto Mono, Lato (its
 *   Regular, Medium and SemiBold: it has no variable file), Atkinson
 *   Hyperlegible Next and Mono, Manrope, Public Sans and Hanken Grotesk,
 *   each in `assets/fonts/<family>/`; and JetBrains Mono 2.304's release
 *   (github.com/JetBrains/JetBrainsMono), its variable upright and italic,
 *   in `assets/fonts/jetbrains-mono/`.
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
 *   them against its coverage; the hub refuses a program with a character
 *   it lacks (hub decision-program.ts).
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
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Font, FontCollection } from "fontkit";
import { z } from "zod";
import coverage from "./house-faces.json" with { type: "json" };

/**
 * Which role a face plays: words, code, paths and IDs, the wordmark, or a
 * candidate: a face offered on the design board's dials beside the
 * product's, for the words, the titles or the code, which no product token
 * sets.
 */
type FaceRole = "sans" | "mono" | "wordmark" | "candidate";

/** A role the product's own tokens set, one face each. */
export type ProductRole = Exclude<FaceRole, "candidate">;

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
  role: FaceRole;
  /**
   * Its `font-style`: upright, or a face's oblique, a file of its own
   * beside the upright's under the same family.
   */
  style: "normal" | "italic";
  /**
   * The `wght` range its pieces keep and its `@font-face` rules declare:
   * {@link axis}, or a narrower range HarfBuzz instances the axis to
   * (subset-font's `variationAxes`), so the pieces carry no variation data
   * for weights no page sets.
   */
  weight: string;
  /**
   * Served as its file stands, one piece, never cut (a licence that forbids
   * modifying the font): its licence's file, in the same folder, which every
   * surface serves beside it.
   */
  whole?: { licence: string };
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
 * The free sets' faces (project assets a78780bf/font-pairs-free.md): each
 * family, its file under `assets/fonts/`, its weights as `font-weight`
 * takes them (a variable file's range, a static file's one weight), and
 * whether it is a mono, whose fallback is Courier's metrics.
 */
const CANDIDATES: readonly (readonly [
  family: string,
  file: string,
  weight: string,
  mono: boolean,
])[] = [
  ["IBM Plex Sans", "ibm-plex-sans/IBMPlexSansVF.ttf", "100 700", false],
  ["IBM Plex Mono", "ibm-plex-mono/IBMPlexMono-Regular.ttf", "400", true],
  ["Source Sans 3", "source-sans-3/SourceSans3VF.ttf", "200 900", false],
  ["Source Code Pro", "source-code-pro/SourceCodeProVF.ttf", "200 900", true],
  ["Red Hat Text", "red-hat-text/RedHatTextVF.ttf", "300 700", false],
  ["Red Hat Mono", "red-hat-mono/RedHatMonoVF.ttf", "300 700", true],
  ["Rubik", "rubik/RubikVF.ttf", "300 900", false],
  ["Roboto Mono", "roboto-mono/RobotoMonoVF.ttf", "100 700", true],
  ["Lato", "lato/Lato-Regular.ttf", "400", false],
  ["Lato", "lato/Lato-Medium.ttf", "500", false],
  ["Lato", "lato/Lato-SemiBold.ttf", "600", false],
  [
    "Atkinson Hyperlegible Next",
    "atkinson-hyperlegible-next/AtkinsonHyperlegibleNextVF.ttf",
    "200 800",
    false,
  ],
  [
    "Atkinson Hyperlegible Mono",
    "atkinson-hyperlegible-mono/AtkinsonHyperlegibleMonoVF.ttf",
    "200 800",
    true,
  ],
  ["Manrope", "manrope/ManropeVF.ttf", "200 800", false],
  ["Public Sans", "public-sans/PublicSansVF.ttf", "100 900", false],
  ["Hanken Grotesk", "hanken-grotesk/HankenGroteskVF.ttf", "100 900", false],
];

/**
 * A candidate's features its pieces leave out beside the picker's: Source
 * Code Pro's `ccmp` composes a letter of the latin piece with a mark only
 * the latin-ext piece holds (G with a combining tilde), which no piece can
 * draw whole.
 */
const LEAVES: Readonly<Record<string, readonly string[]>> = {
  "Source Code Pro": [...PICKER_ONLY, "ccmp"],
};

/** The faces, each one file: the product's, then the candidates'. */
const HOUSE_FACES: readonly HouseFace[] = [
  {
    role: "sans",
    family: "Timeless Sans",
    file: "timeless/TimelessSansVF.woff2",
    dir: "assets",
    hinting: true,
    axis: "300 800",
    // The file's whole range, as it is served; the weight tokens set 400
    // and 500, never its 300 (the owner: "not the too thin variant").
    weight: "300 800",
    leaves: [],
    fallback: ARIAL,
    whole: { licence: "timeless/LICENSE.pdf" },
    style: "normal",
  },
  {
    role: "mono",
    family: "Fragment Mono",
    file: "FragmentMono.ttf",
    dir: "assets",
    // Its ttfautohint instructions, `prep` and `gasp` kept, as every face's
    // are (the owner, 2026-12-06).
    hinting: true,
    // One weight: every mono role sets at 400; a `strong` holding code is
    // the browser's synthetic bold.
    axis: null,
    weight: "400",
    fallback: { metrics: "courierNew", alike: ["Liberation Mono", "Cousine"] },
    leaves: PICKER_ONLY,
    style: "normal",
  },
  {
    role: "wordmark",
    family: "Nunito Variable",
    file: "Nunito.ttf",
    dir: "apple",
    hinting: true,
    axis: "200 1000",
    weight: "200 1000",
    leaves: PICKER_ONLY,
    fallback: ARIAL,
    style: "normal",
  },
  // JetBrains Mono, a candidate for the code: upright and italic, its
  // weight axis kept.
  ...(["normal", "italic"] as const).map((style): HouseFace => ({
    role: "candidate",
    family: "JetBrains Mono",
    file:
      style === "normal"
        ? "jetbrains-mono/JetBrainsMonoVF.ttf"
        : "jetbrains-mono/JetBrainsMonoVF-Italic.ttf",
    dir: "assets",
    hinting: true,
    axis: "100 800",
    weight: "100 800",
    leaves: PICKER_ONLY,
    fallback: { metrics: "courierNew", alike: ["Liberation Mono", "Cousine"] },
    style,
  })),
  // The free sets' faces: each family's file, its weight range as it
  // stands (a static file is one weight).
  ...CANDIDATES.map(([family, file, weight, mono]): HouseFace => ({
    role: "candidate",
    family,
    file,
    dir: "assets",
    hinting: true,
    axis: weight.includes(" ") ? weight : null,
    weight,
    leaves: LEAVES[family] ?? PICKER_ONLY,
    fallback: mono ? COURIER : ARIAL,
    style: "normal",
  })),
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
 * lose what the two make together (JetBrains Mono's IJ with an acute is
 * one glyph, reached only from both in one font).
 */
export const isMark = (point: number): boolean =>
  MARK.test(String.fromCodePoint(point));

/** One piece of a house face as a surface serves it. */
export interface FacePiece extends HouseFace {
  /** Its woff2 bytes. */
  bytes: Uint8Array<ArrayBuffer>;
  /** The cut it is: `latin`, `latin-ext` or `more`; split for a first paint, `first` and `latin`. */
  cut: string;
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
  const [{ create }, { default: subsetFont }, { compress }] = await Promise.all(
    [import("fontkit"), import("subset-font"), import("woff2-encoder")]
  );
  const pieces: FacePiece[] = [];
  for (const face of readHouseFaces()) {
    const file = Buffer.from(face.bytes);
    const font = faceOf(create(file), face.file);
    const held = heldBy(font);
    if (face.whole) {
      pieces.push(wholePiece(face, held));
      continue;
    }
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
        await cutPiece(face, cut, points, {
          subsetFont,
          compress,
          options: subsetOptions(face, keep, options.glyphNames ?? false),
        })
      );
    }
  }
  return pieces;
}

/** A whole face as its one piece: its file's bytes as they stand, every code point it holds. */
const wholePiece = (face: FaceFile, held: number[]): FacePiece => ({
  ...face,
  cut: "whole",
  range: pairsOf(held),
  bytes: face.bytes,
  name: `face-${createHash("sha256").update(face.bytes).digest("hex").slice(0, 16)}.woff2`,
});

/** `face` cut to `points` as one woff2 piece named for its content. */
async function cutPiece(
  face: FaceFile,
  cut: string,
  points: number[],
  tools: {
    compress: (sfnt: Uint8Array) => Promise<Uint8Array>;
    options: { targetFormat: "sfnt" };
    subsetFont: (
      font: Buffer,
      text: string,
      options: { targetFormat: "sfnt" }
    ) => Promise<Buffer>;
  }
): Promise<FacePiece> {
  const sfnt = await tools.subsetFont(
    Buffer.from(face.bytes),
    String.fromCodePoint(...points),
    tools.options
  );
  // One at a time: woff2-encoder 2.0.0 can corrupt an output when two
  // compressions run at once (fixed in its 3.0 beta's notes).
  const bytes = new Uint8Array(await tools.compress(sfnt));
  const hash = createHash("sha256").update(bytes).digest("hex");
  return {
    ...face,
    cut,
    range: pairsOf(points),
    bytes,
    // @limit measured: 16 hex characters are 64 bits of SHA-256; one name per font file the dashboard ships, so two collide after about 2^32 names
    name: `face-${hash.slice(0, 16)}.woff2`,
  };
}

/** What a surface's first paint draws in each face, as text: every character of it, each once or more. */
export type FirstPaintText = Record<FaceRole, string>;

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
  const [{ create }, { default: subsetFont }, { compress }] = await Promise.all(
    [import("fontkit"), import("subset-font"), import("woff2-encoder")]
  );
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
    const tools = {
      subsetFont,
      compress,
      options: subsetOptions(
        face,
        featuresOf(font).filter((tag) => !face.leaves.includes(tag)),
        false
      ),
    };
    pieces.push(await cutPiece(face, "first", [...first, ...marks], tools));
    pieces.push(await cutPiece(face, "latin", [...rest, ...marks], tools));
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

/** A piece's `@font-face` rule, its file at `url`. */
const faceRule = (piece: FacePiece, url: string): string =>
  `@font-face {
  font-family: '${piece.family}';
  font-style: ${piece.style};
  font-display: swap;
  font-weight: ${piece.weight};
  src: url(${url}) format('woff2');
  unicode-range: ${unicodeRange(piece.range)};
}`;

/** A face's fallback rule ({@link FaceFallback}): its local faces, sized to the face. */
const fallbackRule = (fallback: FaceFallback): string =>
  `@font-face {
  font-family: '${fallback.family}';
${Object.entries(fallback.descriptors)
  .map(([name, value]) => `  ${name}: ${value};`)
  .join("\n")}
}`;

/** Each whole face's licence, served beside its file as `<family>-<its name>` (`Timeless-Sans-LICENSE.pdf`). */
const licencesOf = (
  sheet: readonly FacePiece[]
): [string, Uint8Array<ArrayBuffer>][] =>
  HOUSE_FACES.flatMap((face): [string, Uint8Array<ArrayBuffer>][] =>
    face.whole && sheet.some((piece) => piece.file === face.file)
      ? [
          [
            `${face.family.replaceAll(" ", "-")}-${face.whole.licence.split("/").pop()}`,
            new Uint8Array(
              readFileSync(join(FONTS_DIRS[face.dir], face.whole.licence))
            ),
          ],
        ]
      : []
  );

/**
 * The house faces as a surface serves them: a rule per piece, its file at
 * `<at><name>`, then each face's fallback rule; and each piece's file by its
 * name, with each whole face's licence beside it; `pieces` when the surface cuts its own ({@link firstPaintPieces}).
 */
export async function houseFaceSheet(
  at: string,
  pieces?: FacePiece[]
): Promise<{
  css: string;
  files: [name: string, bytes: Uint8Array<ArrayBuffer>][];
}> {
  const sheet = pieces ?? (await houseFacePieces());
  return {
    css: `${[
      ...sheet.map((piece) => faceRule(piece, `${at}${piece.name}`)),
      ...Object.values(COVERAGE.fallbacks).map(fallbackRule),
      ...COVERAGE.candidates.map(fallbackRule),
    ].join("\n")}\n`,
    files: [
      ...sheet.map((piece): [string, Uint8Array<ArrayBuffer>] => [
        piece.name,
        piece.bytes,
      ]),
      ...licencesOf(sheet),
    ],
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
 * The data file's shape: each product face's coverage and fallback by role,
 * each candidate family's fallback, each file's own version string, and the
 * pieces a decision page preloads: the latin pieces of the faces its first
 * paint sets (the sans face's and the mono face's, as a decision page loads
 * them).
 */
export interface HouseCoverage {
  candidates: FaceFallback[];
  faces: Record<ProductRole, FaceCoverage>;
  fallbacks: Record<ProductRole, FaceFallback>;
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

/** The characters of `text` the sans face can't draw, each once, in the order they first stand. */
export const undrawn = (text: string): string[] => [
  ...new Set(
    [...text].filter(
      (char) =>
        !(
          LAYOUT_ONLY.test(char) ||
          holds(COVERAGE.faces.sans.ranges, char.codePointAt(0) ?? 0)
        )
    )
  ),
];

/** A character as a person reads it in a fault: itself and its code point, `⎘ (U+2398)`. */
export const named = (char: string): string =>
  `${char} (U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")})`;
