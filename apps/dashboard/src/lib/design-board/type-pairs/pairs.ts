/**
 * The Sans + Mono pairs the board can be set in, for the owner to pick a
 * house pair whose own files draw the arrows (2026-11-30): today's, and the
 * pairs whose sans and mono both draw ← → ↑ ↓ ↔ ↕ ↖ ↗ ↘ ↙. The board names
 * its pair by `data-pair` and each hold button by `data-pair-hold`;
 * faces.css (scripts/type-pairs.ts writes it) sets `--font-sans`,
 * `--font-mono` and the sans face's cap height from them, so every type
 * role and component reads the pair as the product would.
 */
import measured from "./pairs.json" with { type: "json" };

export const PAIRS = [
  {
    name: "Atkinson Hyperlegible Next + Mono (today)",
    slug: "today",
    short: "Atkinson Hyperlegible (today)",
  },
  { name: "Recursive Sans + Mono", slug: "recursive", short: "Recursive" },
  { name: "Inter + JetBrains Mono", slug: "inter", short: "Inter" },
  { name: "Iosevka Aile + Iosevka", slug: "iosevka", short: "Iosevka Aile" },
  {
    name: "Space Grotesk + Space Mono",
    slug: "space",
    short: "Space Grotesk",
  },
  { name: "Host Grotesk + Fira Code", slug: "host", short: "Host Grotesk" },
  { name: "Geist + Geist Mono", slug: "geist", short: "Geist" },
] as const;

export type Pair = (typeof PAIRS)[number]["name"];
type Slug = (typeof PAIRS)[number]["slug"];

/** Today's pair: the board as the product draws it. */
export const TODAY: Pair = "Atkinson Hyperlegible Next + Mono (today)";

/** The pair's name in CSS (`data-pair`, `data-pair-hold`). */
export const slugOf = (pair: Pair): Slug =>
  PAIRS.find((one) => one.name === pair)?.slug ?? "today";

/** A face of a pair as the script measured it: its name and the code points its pieces hold. */
export interface PairFace {
  ranges: number[][];
  short: string;
}

/** The pair's sans and mono faces. */
export const facesOf = (pair: Pair): { mono: PairFace; sans: PairFace } =>
  measured[slugOf(pair)];

/** Whether `face` draws `char` itself, rather than a face after it in the stack. */
export const draws = (face: PairFace, char: string): boolean => {
  const point = char.codePointAt(0) ?? 0;
  return face.ranges.some(([from = 0, to = 0]) => point >= from && point <= to);
};
