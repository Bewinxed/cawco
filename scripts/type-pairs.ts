/**
 * Writes the design board's Sans + Mono pairs (the board's Type pair dial,
 * apps/dashboard/src/lib/design-board/type-pairs/): the pairs whose own
 * files draw the arrows, so the owner can pick a house pair that sets
 * ← → ↑ ↓ without an OS face (their ask of 2026-11-30). Nothing in the
 * product reads them.
 *
 * Each face is cut from its foundry's latest release (or, where the foundry
 * publishes none, the file Google Fonts publishes, pinned by commit), each
 * download held to its SHA-256. Fontsource's packages are not used: their
 * pieces carry Google's latin and latin-ext ranges only, and the arrows
 * (U+2190–21FF) and technical symbols (U+2300–23FF) the dial is for are in
 * neither.
 *
 * - Each face is cut into three woff2 pieces, as the house faces are
 *   (core house-faces.ts: HarfBuzz's subsetter, Google's woff2 encoder):
 *   Google's latin range, its latin-ext range, and the arrows and technical
 *   symbols. Each piece's `unicode-range` is the code points it holds, so a
 *   character a face lacks falls to the next face in the stack, never to a
 *   blank. A variable face keeps wght 400–700, the weights a house surface
 *   sets (400 and 500, and 700 where `strong` makes it bolder); a static
 *   face is its Regular, Medium and Bold files where it has them.
 * - Recursive is one variable file for both roles: pinned to CASL 0,
 *   slnt 0 and CRSV 0.5 (linear, upright, roman forms), then to MONO 0 for
 *   the sans face and MONO 1 for the mono, so each role is its own family
 *   and no element sets `font-variation-settings`.
 * - Each face gets a fallback of its own, as the house faces do: the local
 *   face a desk and a phone have, sized to it by Capsize's `createFontStack`
 *   from the face's latin piece, so lines laid out before the face lands
 *   are the lines laid out after.
 * - `pairs.json` keeps each face's measures, read from its latin piece (cap
 *   height, x-height, ascent, descent and line gap, of the em) and the code
 *   points its pieces hold, with today's pair read from the house files.
 *   The board's specimen reads which of its glyphs a face lacks from it,
 *   and `mono-figure` takes the sans face's cap height from the pair's rule.
 *
 * - Timeless (Timeless Type Family 1.094, the owner's own download,
 *   2026-11-30) is served as its foundry made it: its licence lets an app
 *   embed the fonts, with LICENSE.pdf beside them, and forbids modifying
 *   them, so its variable WOFF2s stand uncut in `type-pairs/timeless/`
 *   (never deleted by this script), read here for their ranges and
 *   measures. Its Sans is set at the owner's playground cut (Grotesk, the
 *   STYL axis at its default 0, no alternates, weight 300: his link's
 *   restored controls) for body and UI with Geist Mono for code; its
 *   second pair sets Timeless Serif (and its italic) in the title and kpi
 *   roles besides.
 *
 *   bun scripts/type-pairs.ts   download (cached under $XDG_CACHE_HOME), cut, write
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFontStack } from "@capsizecss/core";
import arial from "@capsizecss/metrics/arial";
import courierNew from "@capsizecss/metrics/courierNew";
import timesNewRoman from "@capsizecss/metrics/timesNewRoman";
import { fromBuffer } from "@capsizecss/unpack";
import { create, type Font } from "fontkit";
import subsetFont from "subset-font";
import { compress } from "woff2-encoder";
import {
  featuresOf,
  heldBy,
  isMark,
  pairsOf,
} from "../packages/core/src/house-faces";
import { formatText } from "./fmt";

const OUT = new URL(
  "../apps/dashboard/src/lib/design-board/type-pairs/",
  import.meta.url
).pathname;
const ASSETS = new URL("../assets/fonts/", import.meta.url).pathname;
const CACHE = join(process.env.XDG_CACHE_HOME ?? tmpdir(), "cawco-type-pairs");

const fail = (line: string): never => {
  console.error(`type pairs: ${line}`);
  process.exit(1);
};

/** A published file: its URL and its SHA-256. */
interface Release {
  sha256: string;
  url: string;
}

/** One of a face's files: a member of its release's zip, or the release itself. */
interface FaceFile {
  /** Its own release, when it is not the face's. */
  from?: Release;
  member?: string;
  /** A static file's weight. */
  weight?: number;
}

/** What a face is set as: a fallback is a local face of the same kind. */
type Role = "sans" | "mono" | "serif";

interface FaceSource {
  family: string;
  files: FaceFile[];
  /** Its release (a zip, or the font itself). */
  from: Release;
  licence: { from: Release; member?: string };
  /** Axes pinned to one value before the cut. */
  pin?: Record<string, number>;
  /** What the dial calls the face. */
  short: string;
}

interface PairSource {
  mono: FaceSource;
  sans: FaceSource;
  slug: string;
}

const GITHUB = "https://github.com";
/** google/fonts at the commit that added each file read here. */
const GOOGLE = `${GITHUB}/google/fonts/raw/5026800714d07231937d92eb4cceabf06e05d74e/ofl`;

const RECURSIVE: Release = {
  url: `${GITHUB}/arrowtype/recursive/releases/download/v1.085/ArrowType-Recursive-1.085.zip`,
  sha256: "cbcbdf7a0e181d284a9235e09ed5f3873e527bc5dd1d977df71cdc1ff937da02",
};
const INTER: Release = {
  url: `${GITHUB}/rsms/inter/releases/download/v4.1/Inter-4.1.zip`,
  sha256: "9883fdd4a49d4fb66bd8177ba6625ef9a64aa45899767dde3d36aa425756b11e",
};
const JETBRAINS: Release = {
  url: `${GITHUB}/JetBrains/JetBrainsMono/releases/download/v2.304/JetBrainsMono-2.304.zip`,
  sha256: "6f6376c6ed2960ea8a963cd7387ec9d76e3f629125bc33d1fdcd7eb7012f7bbf",
};
const IOSEVKA_AILE: Release = {
  url: `${GITHUB}/be5invis/Iosevka/releases/download/v34.9.2/PkgTTF-Unhinted-IosevkaAile-34.9.2.zip`,
  sha256: "a51ec2cb858dfbe6733687c79ddaa6d163029a030d6ea112cbfc5aa3bb1297ae",
};
const IOSEVKA: Release = {
  url: `${GITHUB}/be5invis/Iosevka/releases/download/v34.9.2/PkgTTF-Unhinted-Iosevka-34.9.2.zip`,
  sha256: "98d75a7d3587c6f981b999ed9229100babe102cb7917018963bca8aed567bbeb",
};
/** Iosevka's licence, as its repository keeps it at the release's tag. */
const IOSEVKA_LICENCE: Release = {
  url: `${GITHUB}/be5invis/Iosevka/raw/v34.9.2/LICENSE.md`,
  sha256: "4ba53c7c1cb39279aae5f8d7d22054c485c71169920e5a36ed098b115e2e3c5d",
};
const SPACE_GROTESK: Release = {
  url: `${GITHUB}/floriankarsten/space-grotesk/releases/download/2.0.0/SpaceGrotesk-2.0.0.zip`,
  sha256: "53b415577d4139248555300710bea0d268c7a5be67b93de53b716a9736cabffd",
};
const FIRA_CODE: Release = {
  url: `${GITHUB}/tonsky/FiraCode/releases/download/6.2/Fira_Code_v6.2.zip`,
  sha256: "0949915ba8eb24d89fd93d10a7ff623f42830d7c5ffc3ecbf960e4ecad3e3e79",
};

const statics = (member: (style: string) => string): FaceFile[] =>
  (
    [
      ["Regular", 400],
      ["Medium", 500],
      ["Bold", 700],
    ] as const
  ).map(([style, weight]) => ({ member: member(style), weight }));

const RECURSIVE_PIN = { CASL: 0, slnt: 0, CRSV: 0.5 };
const RECURSIVE_FILE =
  "ArrowType-Recursive-1.085/Recursive_Desktop/Recursive_VF_1.085.ttf";
const RECURSIVE_LICENCE = {
  from: RECURSIVE,
  member: "ArrowType-Recursive-1.085/LICENSE.txt",
};

/** A face served uncut from the pair's folder, as its foundry made it (Timeless: its licence forbids modifying it). */
interface UncutFace {
  family: string;
  /** Its upright file and, when it has one, its italic, in `type-pairs/<dir>/`. */
  file: string;
  italic?: string;
  role: Role;
  short: string;
}

/** A pair set in uncut faces: its sans (and display), the house's Geist Mono for code. */
interface UncutPair {
  /** The faces' folder under type-pairs/, which this script never deletes. */
  dir: string;
  /** A face for the title and kpi roles. */
  display?: UncutFace;
  sans: UncutFace;
  slug: string;
  /** The UI weights the pair sets: normal and medium (the owner's cut is 300). */
  weights: { medium: number; normal: number };
}

const TIMELESS_SANS: UncutFace = {
  family: "Pair Timeless Sans",
  short: "Timeless Sans Grotesk",
  role: "sans",
  file: "TimelessSansVF.woff2",
};

/** The uncut pairs, after the cut ones in the dial's order. */
const UNCUT: readonly UncutPair[] = [
  {
    slug: "timeless",
    dir: "timeless",
    sans: TIMELESS_SANS,
    weights: { normal: 300, medium: 400 },
  },
  {
    slug: "timeless-serif",
    dir: "timeless",
    sans: TIMELESS_SANS,
    display: {
      family: "Pair Timeless Serif",
      short: "Timeless Serif",
      role: "serif",
      file: "TimelessSerifVF.woff2",
      italic: "TimelessSerifItalicVF.woff2",
    },
    weights: { normal: 300, medium: 400 },
  },
];

/** The pairs after today's, in the dial's order. */
const PAIRS: readonly PairSource[] = [
  {
    slug: "recursive",
    sans: {
      family: "Pair Recursive Sans",
      short: "Recursive Sans",
      from: RECURSIVE,
      files: [{ member: RECURSIVE_FILE }],
      pin: { ...RECURSIVE_PIN, MONO: 0 },
      licence: RECURSIVE_LICENCE,
    },
    mono: {
      family: "Pair Recursive Mono",
      short: "Recursive Mono",
      from: RECURSIVE,
      files: [{ member: RECURSIVE_FILE }],
      pin: { ...RECURSIVE_PIN, MONO: 1 },
      licence: RECURSIVE_LICENCE,
    },
  },
  {
    slug: "inter",
    sans: {
      family: "Pair Inter",
      short: "Inter",
      from: INTER,
      files: [{ member: "InterVariable.ttf" }],
      licence: { from: INTER, member: "LICENSE.txt" },
    },
    mono: {
      family: "Pair JetBrains Mono",
      short: "JetBrains Mono",
      from: JETBRAINS,
      files: [{ member: "fonts/variable/JetBrainsMono[wght].ttf" }],
      licence: { from: JETBRAINS, member: "OFL.txt" },
    },
  },
  {
    slug: "iosevka",
    sans: {
      family: "Pair Iosevka Aile",
      short: "Iosevka Aile",
      from: IOSEVKA_AILE,
      files: statics((style) => `IosevkaAile-${style}.ttf`),
      licence: { from: IOSEVKA_LICENCE },
    },
    mono: {
      family: "Pair Iosevka",
      short: "Iosevka",
      from: IOSEVKA,
      files: statics((style) => `Iosevka-${style}.ttf`),
      licence: { from: IOSEVKA_LICENCE },
    },
  },
  {
    slug: "space",
    sans: {
      family: "Pair Space Grotesk",
      short: "Space Grotesk",
      from: SPACE_GROTESK,
      files: [{ member: "SpaceGrotesk-2.0.0/ttf/SpaceGrotesk[wght].ttf" }],
      licence: { from: SPACE_GROTESK, member: "SpaceGrotesk-2.0.0/OFL.txt" },
    },
    mono: {
      family: "Pair Space Mono",
      short: "Space Mono",
      // Google Fonts' files, the only ones published (googlefonts/spacemono
      // has no release); Space Mono has no Medium.
      from: {
        url: `${GOOGLE}/spacemono/SpaceMono-Regular.ttf`,
        sha256:
          "95837e182baeeada83368f7748db28357f0a1b75c6b84ff7065b5edf933c8e18",
      },
      files: [
        { weight: 400 },
        {
          from: {
            url: `${GOOGLE}/spacemono/SpaceMono-Bold.ttf`,
            sha256:
              "405e73d41afb7e5906efce206a326af5c956f38e255f35421c260e861e599c59",
          },
          weight: 700,
        },
      ],
      licence: {
        from: {
          url: `${GOOGLE}/spacemono/OFL.txt`,
          sha256:
            "8e4ee42b2553e1e01504e61cb0d46d148cd8c9e5eacaa3622a7df2d4f2955b9f",
        },
      },
    },
  },
  {
    slug: "host",
    sans: {
      family: "Pair Host Grotesk",
      short: "Host Grotesk",
      // Google Fonts' 1.003, newer than the foundry's own 1.002 release.
      from: {
        url: `${GOOGLE}/hostgrotesk/HostGrotesk%5Bwght%5D.ttf`,
        sha256:
          "74c77b8e850d58dd3d8b22e39111a73bef3450de9fb57018ef99119f2d484f5d",
      },
      files: [{}],
      licence: {
        from: {
          url: `${GOOGLE}/hostgrotesk/OFL.txt`,
          sha256:
            "f04ad0873907546e160c7a79b1e42bd3cd380c7e5ee4c1b3c11f43faca1675e7",
        },
      },
    },
    mono: {
      family: "Pair Fira Code",
      short: "Fira Code",
      from: FIRA_CODE,
      files: [{ member: "variable_ttf/FiraCode-VF.ttf" }],
      licence: {
        from: {
          url: `${GITHUB}/tonsky/FiraCode/raw/6.2/LICENSE`,
          sha256:
            "1d41e10031ab125302780a05ec4c91d218e47db0c7e37cf315cce5e608cdc25c",
        },
      },
    },
  },
];

/**
 * Features only `font-feature-settings` reaches (a glyph picker's `aalt`,
 * stylistic sets, character variants), which no house stylesheet writes:
 * left out, with every glyph only they reach (most of Iosevka's weight).
 */
const PICKED_ONLY = /^(?:aalt|ss\d\d|cv\d\d)$/u;

/** The weights a house surface sets: 400 and 500, and 700 for `strong`. */
const WEIGHTS = { min: 400, max: 700 } as const;

/** How each face is cut, in order: a code point goes to the first cut whose range holds it. */
const CUTS: readonly {
  name: string;
  range: readonly (readonly [number, number])[];
  marks: boolean;
}[] = [
  {
    // Google Fonts' latin range, as core house-faces.ts cuts it.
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
    // Google Fonts' latin-ext range.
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
  {
    // Arrows and technical symbols: ← → ↔ ↩ ↵ ⇧ and ⌘ ⌥ ⌃ ⎋.
    name: "arrows",
    marks: false,
    range: [
      [0x21_90, 0x21_ff],
      [0x23_00, 0x23_ff],
    ],
  },
];

const holds = (
  ranges: readonly (readonly number[])[],
  point: number
): boolean => ranges.some(([from, to]) => point >= from && point <= to);

/** A release's bytes, from the cache or the network, held to its SHA-256. */
async function fetched(release: Release): Promise<Buffer> {
  const at = join(
    CACHE,
    createHash("sha256").update(release.url).digest("hex").slice(0, 16)
  );
  let bytes: Buffer;
  if (existsSync(at)) {
    bytes = readFileSync(at);
  } else {
    const response = await fetch(release.url);
    if (!response.ok) {
      return fail(`${release.url} answered ${response.status}.`);
    }
    bytes = Buffer.from(await response.arrayBuffer());
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(at, bytes);
  }
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (sha !== release.sha256) {
    rmSync(at);
    return fail(`${release.url} is ${sha}, not the pinned ${release.sha256}.`);
  }
  return bytes;
}

const PATTERN = /[[*?]/gu;

/** One member of a release's zip (`unzip`, which every desk has). */
async function memberOf(release: Release, member?: string): Promise<Buffer> {
  const bytes = await fetched(release);
  if (!member) {
    return bytes;
  }
  const zip = join(
    CACHE,
    `${createHash("sha256").update(release.url).digest("hex").slice(0, 16)}`
  );
  // unzip reads a member's name as a pattern: `[`, `*` and `?` stand for themselves in brackets.
  const run = Bun.spawnSync(
    ["unzip", "-p", zip, member.replaceAll(PATTERN, (char) => `[${char}]`)],
    { env: process.env }
  );
  if (run.exitCode !== 0 || run.stdout.length === 0) {
    return fail(`${member} is not in ${release.url}.`);
  }
  return Buffer.from(run.stdout);
}

const fontOf = (bytes: Uint8Array): Font => {
  const font = create(Buffer.from(bytes));
  if ("fonts" in font) {
    return fail("a pair's face is one font, never a collection");
  }
  return font;
};

/** A face's measures, of the em. */
interface Measures {
  ascent: number;
  capHeight: number;
  descent: number;
  lineGap: number;
  xHeight: number;
}

/** A face as pairs.json keeps it. */
interface FaceRecord {
  family: string;
  measures: Measures;
  /** The code points its pieces hold, as inclusive pairs. */
  ranges: [number, number][];
  short: string;
  /** Its pieces' woff2 bytes, by cut, summed over its files. */
  woff2: Record<string, number>;
}

const round = (value: number) => Math.round(value * 10_000) / 10_000;

async function measuresOf(sfnt: Uint8Array): Promise<Measures> {
  const own = await fromBuffer(Buffer.from(sfnt));
  const em = own.unitsPerEm;
  return {
    capHeight: round(own.capHeight / em),
    xHeight: round(own.xHeight / em),
    ascent: round(own.ascent / em),
    descent: round(Math.abs(own.descent) / em),
    lineGap: round(own.lineGap / em),
  };
}

const CAMEL = /[A-Z]/gu;

/** Each role's local face and its metric-alike, Capsize's measures of it. */
const LOCAL = {
  sans: { local: arial, alike: ["Liberation Sans", "Arimo"] },
  mono: { local: courierNew, alike: ["Liberation Mono", "Cousine"] },
  serif: { local: timesNewRoman, alike: ["Liberation Serif", "Tinos"] },
} as const;

/** The local fallback rule of `family` (Capsize names it `<family> Fallback`), sized to it from `sfnt`. */
async function fallbackRule(
  family: string,
  role: Role,
  sfnt: Uint8Array
): Promise<string> {
  const own = await fromBuffer(Buffer.from(sfnt));
  const { local, alike } = LOCAL[role];
  const { fontFaces } = createFontStack(
    [{ ...own, familyName: family }, local],
    { fontFaceFormat: "styleObject" }
  );
  const rule = fontFaces[0]?.["@font-face"];
  if (!rule) {
    return fail(`Capsize made no fallback rule for ${family}.`);
  }
  const { fontFamily, src, ...overrides } = rule;
  return `@font-face {
  font-family: "${String(fontFamily).replaceAll('"', "")}";
  src: ${[String(src), ...alike.map((name) => `local("${name}")`)].join(", ").replaceAll("'", '"')};
${Object.entries(overrides)
  .map(
    ([name, value]) =>
      `  ${name.replace(CAMEL, (letter) => `-${letter.toLowerCase()}`)}: ${String(value)};`
  )
  .join("\n")}
}`;
}

const hex = (point: number) => point.toString(16).toUpperCase();
const unicodeRange = (ranges: [number, number][]) =>
  ranges
    .map(([from, to]) =>
      from === to ? `U+${hex(from)}` : `U+${hex(from)}-${hex(to)}`
    )
    .join(", ");

/** The axes HarfBuzz pins and keeps for `font`: its pins, and wght narrowed to {@link WEIGHTS}. */
type Axes = Record<string, number | { min: number; max: number }>;

/** The axes to pin and keep for `font`: wght to {@link WEIGHTS} within its own range. */
function axesOf(font: Font, pin: Record<string, number> = {}): Axes {
  const { wght } = font.variationAxes;
  if (!wght) {
    return pin;
  }
  return {
    ...pin,
    wght: {
      min: Math.max(wght.min, WEIGHTS.min),
      max: Math.min(wght.max, WEIGHTS.max),
    },
  };
}

/** A face's `font-weight` descriptor: a static file's weight, or the variable range it keeps. */
const weightOf = (file: { weight?: number }, axes: Axes): string => {
  if (file.weight !== undefined) {
    return String(file.weight);
  }
  const { wght } = axes;
  return typeof wght === "object" ? `${wght.min} ${wght.max}` : "400";
};

/** One cut piece: its sfnt (for measuring), its woff2 and the code points it holds. */
interface Piece {
  bytes: Uint8Array;
  cut: string;
  range: [number, number][];
  sfnt: Uint8Array;
}

/** `bytes` cut into its pieces, one per cut that holds any of its code points. */
async function piecesOf(bytes: Uint8Array, pin?: Record<string, number>) {
  const font = fontOf(bytes);
  const axes = axesOf(font, pin);
  // subset-font's options its types leave out: the features kept and the axes.
  const options: {
    targetFormat: "sfnt";
    keepFeatures: string[];
    variationAxes?: Axes;
  } = {
    targetFormat: "sfnt",
    keepFeatures: featuresOf(font).filter((tag) => !PICKED_ONLY.test(tag)),
    ...(Object.keys(axes).length > 0 ? { variationAxes: axes } : {}),
  };
  const held = heldBy(font);
  const marks = held.filter(isMark);
  const placed = new Set<number>();
  const pieces: Piece[] = [];
  for (const cut of CUTS) {
    const own = held.filter(
      (point) =>
        !(placed.has(point) || isMark(point)) && holds(cut.range, point)
    );
    if (own.length === 0) {
      continue;
    }
    for (const point of own) {
      placed.add(point);
    }
    const points = [
      ...own,
      ...marks.filter((point) => cut.marks || holds(cut.range, point)),
    ];
    const sfnt = new Uint8Array(
      await subsetFont(
        Buffer.from(bytes),
        String.fromCodePoint(...points),
        options
      )
    );
    // One at a time: woff2-encoder 2.0.0 can corrupt an output when two
    // compressions run at once (core house-faces.ts).
    const woff2 = new Uint8Array(await compress(sfnt));
    pieces.push({
      cut: cut.name,
      sfnt,
      bytes: woff2,
      range: pairsOf(heldBy(fontOf(woff2))),
    });
  }
  return {
    pieces,
    weight: (file: { weight?: number }) => weightOf(file, axes),
  };
}

/** Cuts one face into its pieces in the pair's folder; returns its rules and its record. */
async function cutFace(
  slug: string,
  role: Role,
  face: FaceSource
): Promise<{ rules: string[]; record: FaceRecord }> {
  const rules: string[] = [];
  const woff2: Record<string, number> = {};
  const held: [number, number][] = [];
  let latin: Uint8Array | undefined;
  for (const file of face.files) {
    const bytes = await memberOf(file.from ?? face.from, file.member);
    const { pieces, weight } = await piecesOf(bytes, face.pin);
    for (const piece of pieces) {
      held.push(...piece.range);
      // The Regular's (or the variable file's) latin piece is the one measured.
      if (piece.cut === "latin" && (file.weight ?? 400) === 400) {
        latin = piece.sfnt;
      }
      const name = [role, file.weight, piece.cut]
        .filter((part) => part !== undefined)
        .join("-");
      writeFileSync(join(OUT, slug, `${name}.woff2`), piece.bytes);
      woff2[piece.cut] = (woff2[piece.cut] ?? 0) + piece.bytes.length;
      rules.push(`@font-face {
  font-family: "${face.family}";
  font-style: normal;
  font-display: swap;
  font-weight: ${weight(file)};
  src: url("./${slug}/${name}.woff2") format("woff2");
  unicode-range: ${unicodeRange(piece.range)};
}`);
    }
  }
  if (!latin) {
    return fail(`${face.family} has no latin piece.`);
  }
  rules.push(await fallbackRule(face.family, role, latin));
  const licence = await memberOf(face.licence.from, face.licence.member);
  writeFileSync(join(OUT, slug, `${role}-LICENSE.txt`), licence);
  return {
    rules,
    record: {
      family: face.family,
      short: face.short,
      measures: await measuresOf(latin),
      ranges: pairsOf(
        held.flatMap(([from, to]) =>
          Array.from({ length: to - from + 1 }, (_, at) => from + at)
        )
      ),
      woff2,
    },
  };
}

/** An uncut face's rules and record, read from its folder: each file's range as it holds it, its weights its own axis's. */
async function uncutFace(
  dir: string,
  face: UncutFace
): Promise<{ rules: string[]; record: FaceRecord }> {
  const files = [
    { file: face.file, style: "normal" },
    ...(face.italic ? [{ file: face.italic, style: "italic" }] : []),
  ];
  const rules: string[] = [];
  const held: number[] = [];
  const woff2: Record<string, number> = {};
  for (const { file, style } of files) {
    const bytes = readFileSync(join(OUT, dir, file));
    const font = fontOf(bytes);
    const { wght } = font.variationAxes;
    const points = heldBy(font);
    held.push(...points);
    woff2[style] = bytes.length;
    rules.push(`@font-face {
  font-family: "${face.family}";
  font-style: ${style};
  font-display: swap;
  font-weight: ${wght ? `${wght.min} ${wght.max}` : "400"};
  src: url("./${dir}/${file}") format("woff2");
  unicode-range: ${unicodeRange(pairsOf(points))};
}`);
  }
  const upright = readFileSync(join(OUT, dir, face.file));
  rules.push(await fallbackRule(face.family, face.role, upright));
  return {
    rules,
    record: {
      family: face.family,
      short: face.short,
      measures: await measuresOf(upright),
      ranges: pairsOf(held),
      woff2,
    },
  };
}

/** Today's faces, read from the house files: what of the three cuts they hold. */
async function todayOf(
  file: string,
  family: string,
  short: string
): Promise<FaceRecord> {
  const bytes = readFileSync(join(ASSETS, file));
  const font = fontOf(bytes);
  const within = CUTS.flatMap((cut) => cut.range);
  return {
    family,
    short,
    measures: await measuresOf(bytes),
    ranges: pairsOf(heldBy(font).filter((point) => holds(within, point))),
    woff2: {},
  };
}

/**
 * Where a pair sets the board: picked or held (`data-pair`, which the board
 * points at a held hold button's pair, DesignBoard.svelte). A cut pair's
 * hold button is set in its pair besides, its cut pieces small; an uncut
 * pair's is not, so its whole files are fetched only once it is picked or
 * held. Today's pair is the base sheet's, so it has no board place. No
 * place reads the hold through `:has()` on the board: Chromium restyles a
 * `:has()` subject on every node put anywhere under it, matching the
 * argument over the whole board each time.
 */
const placesOf = (slug: string, today: boolean, uncut: boolean) => [
  ...(today ? [] : [`[data-board][data-pair="${slug}"]`]),
  ...(uncut ? [] : [`[data-pair-hold="${slug}"]`]),
];

/**
 * A pair's rule: its faces (a display face for the title and kpi roles,
 * theme.css `type-title`, `type-kpi`) and, for an uncut pair, its own UI
 * weights. Its weights cut its sans and display faces alone: mono keeps
 * its own (theme.css `--weight-mono`, which `type-code` reads), and the
 * pair names it for mono that only inherits a weight (MONO_HELD, below).
 */
const pairRule = (
  places: string[],
  { sans, mono, display, weights }: PairRecord
) => `  ${places.join(",\n  ")} {
    --font-sans: "${sans.family}", "${sans.family} Fallback", ui-sans-serif, system-ui, sans-serif;${
      display
        ? `
    --font-display: "${display.family}", "${display.family} Fallback", ui-serif, serif;`
        : ""
    }
    --font-mono: "${mono.family}", "${mono.family} Fallback", ui-monospace, monospace;
    --cap-height-sans: ${sans.measures.capHeight};${
      weights
        ? `
    --font-weight-normal: ${weights.normal};
    --font-weight-medium: ${weights.medium};
    --pair-weight-mono: var(--weight-mono);`
        : ""
    }
  }`;

/**
 * What sets the mono face and leaves its weight to inheritance (the base
 * sheet's code elements, design.css `font-mono`, `mono-figure`) takes the
 * weight a cut pair names for mono. Under a pair that names none the
 * declaration is invalid at computed-value time, so the weight inherits as
 * it would with no rule here. In the components layer, a weight a utility
 * sets (a role, `font-medium`) still wins.
 */
const MONO_HELD = `  [data-board] :is(code, kbd, samp, pre, .font-mono, .mono-figure) {
    font-weight: var(--pair-weight-mono);
  }`;

/** A pair as pairs.json keeps it. */
interface PairRecord {
  display?: FaceRecord;
  mono: FaceRecord;
  sans: FaceRecord;
  weights?: { medium: number; normal: number };
}

const records: Record<string, PairRecord> = {
  today: {
    sans: await todayOf("Geist.ttf", "Geist Variable", "Geist"),
    mono: await todayOf("GeistMono.ttf", "Geist Mono Variable", "Geist Mono"),
  },
};
const faceRules: string[] = [];
for (const pair of PAIRS) {
  rmSync(join(OUT, pair.slug), { recursive: true, force: true });
  mkdirSync(join(OUT, pair.slug), { recursive: true });
  const sans = await cutFace(pair.slug, "sans", pair.sans);
  const mono = await cutFace(pair.slug, "mono", pair.mono);
  faceRules.push(...sans.rules, ...mono.rules);
  records[pair.slug] = { sans: sans.record, mono: mono.record };
}
const written = new Set<string>();
for (const pair of UNCUT) {
  const made: FaceRecord[] = [];
  for (const face of [pair.sans, ...(pair.display ? [pair.display] : [])]) {
    const one = await uncutFace(pair.dir, face);
    if (!written.has(face.family)) {
      written.add(face.family);
      faceRules.push(...one.rules);
    }
    made.push(one.record);
  }
  const [sans = fail(`${pair.slug} has no sans face.`), display] = made;
  records[pair.slug] = {
    sans,
    mono: records.today.mono,
    ...(display ? { display } : {}),
    weights: pair.weights,
  };
}

const uncutSlugs = new Set(UNCUT.map((pair) => pair.slug));
const placed = Object.entries(records).map(([slug, record]) => ({
  places: placesOf(slug, slug === "today", uncutSlugs.has(slug)),
  record,
}));
const css = `/* Written by scripts/type-pairs.ts (it says where each face comes from
   and how it is cut); edit that, then run \`bun run type-pairs\`.

   The pairs the board's Type pair dial sets it in, for the board only:
   nothing in the product reads these families. The board names its pair
   by \`data-pair\` and each hold button by \`data-pair-hold\`; holding a
   pair's button down (by pointer or by keyboard) points \`data-pair\` at
   it for as long as it is held (DesignBoard.svelte). A face is fetched
   only when text is set in it, so the board loads a pair's pieces once it
   is picked or held. */
${faceRules.join("\n")}

@layer components {
${placed.map(({ places, record }) => pairRule(places, record)).join("\n")}
${MONO_HELD}
}
`;
const cssPath = join(OUT, "faces.css");
writeFileSync(cssPath, await formatText(cssPath, css));
const jsonPath = join(OUT, "pairs.json");
writeFileSync(
  jsonPath,
  await formatText(jsonPath, `${JSON.stringify(records)}\n`)
);
for (const [slug, record] of Object.entries(records)) {
  const { sans, mono } = record;
  const kb = (face: FaceRecord) =>
    Object.entries(face.woff2)
      .map(([cut, bytes]) => `${cut} ${(bytes / 1024).toFixed(1)} KB`)
      .join(", ");
  console.log(
    `${slug}: ${[sans, ...(record.display ? [record.display] : []), mono]
      .map(
        (face) => `${face.short} cap ${face.measures.capHeight} (${kb(face)})`
      )
      .join(" · ")}`
  );
}
