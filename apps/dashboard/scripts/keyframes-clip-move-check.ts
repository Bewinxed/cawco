/**
 * Part of `bun run check`: no `@keyframes` cuts an element (`clip-path`) and
 * moves it (`transform`, `translate`, `scale`, `rotate`). It is the
 * stylesheet half of house/no-clip-with-move
 * (scripts/lint/design/clip-move.mjs), which reads scripts.
 *
 * It prevents a crash. Chromium keeps a clip-path animation's compositing
 * decision on the element and holds the animation weakly, so when a later
 * animation of the same move displaces one that did both, the element's next
 * pre-paint fails CHECK(GetClipPathAnimation(layout_object)) and the renderer
 * dies with SIGTRAP. First met on 2026-10-24, in Chromium 156, when a second
 * slide started on a transcript row that was sliding and cut at once
 * (be431e3dd1). The cut in a `@keyframes` of its own, on the same timing,
 * looks the same and is never the one displaced.
 *
 * A `@keyframes` is one effect, so the cut and the move count together
 * whichever of its frames holds each. Every sheet and every component's
 * `<style>` is read as written, by PostCSS and not by a Biome plugin: Biome
 * does not parse theme.css, where the theme's own keyframes are.
 *
 * Before it reads the tree it judges a planted sheet and component, and
 * stops unless it refuses exactly their mistakes.
 *
 * Prints `file:line: @keyframes name`; exits 1 on any.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { ROOT, repoFiles } from "../../../scripts/lib/repo-files";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["apps/", "packages/", "site/"];

const SHEET = /\.(?:css|svelte)$/u;
const STYLE = /(<style\b[^>]*>)([\s\S]*?)<\/style>/gu;
const KEYFRAMES = /^(?:-webkit-)?keyframes$/iu;
const CUT = /^(?:-webkit-)?clip-path$/iu;
const MOVE = /^(?:(?:-webkit-)?transform|translate|scale|rotate)$/iu;

/** The CSS `text` of `file` holds, each piece with the lines above it: a sheet whole, a component's `<style>`s. */
const cssOf = (file: string, text: string): { above: number; css: string }[] =>
  file.endsWith(".svelte")
    ? [...text.matchAll(STYLE)].map(({ 1: tag = "", 2: css = "", index }) => ({
        above: text.slice(0, index + tag.length).split("\n").length - 1,
        css,
      }))
    : [{ above: 0, css: text }];

/** Each `@keyframes` of `file` that cuts and moves, as `file:line: @keyframes name`. */
const cutsAndMoves = (file: string, text: string): string[] => {
  const found: string[] = [];
  for (const { above, css } of cssOf(file, text)) {
    postcss.parse(css, { from: file }).walkAtRules(KEYFRAMES, (rule) => {
      let cuts = false;
      let moves = false;
      rule.walkDecls(({ prop }) => {
        cuts ||= CUT.test(prop);
        moves ||= MOVE.test(prop);
      });
      if (cuts && moves) {
        const line = above + (rule.source?.start?.line ?? 0);
        found.push(`${file}:${line}: @keyframes ${rule.params}`);
      }
    });
  }
  return found;
};

/** A cut and a move in one frame, across two and inside a theme, and beside them what is left alone. */
const PLANTED: [file: string, text: string][] = [
  [
    "sheet.css",
    `@keyframes one-frame { from { clip-path: inset(0); translate: 0 8px; } }
@keyframes two-frames { from { clip-path: inset(0); } to { transform: none; } }
@theme static {
  @keyframes themed { to { rotate: 4deg; clip-path: none; } }
}
@keyframes cut-alone { from { clip-path: inset(0); opacity: 0; } }
@keyframes move-alone { from { scale: 0.9; } /* clip-path: none; */ }
@keyframes named-alike { from { --clip-path: 1; translate: 0 8px; } }
.still { clip-path: inset(0); translate: 0 8px; }`,
  ],
  [
    "part.svelte",
    `<p class="x">@keyframes</p>

<style>
  @keyframes styled {
    from { clip-path: inset(0); scale: 0.9; }
  }
</style>`,
  ],
];
const REFUSED = [
  "sheet.css:1: @keyframes one-frame",
  "sheet.css:2: @keyframes two-frames",
  "sheet.css:4: @keyframes themed",
  "part.svelte:4: @keyframes styled",
];
const planted = PLANTED.flatMap(([file, text]) => cutsAndMoves(file, text));
if (planted.join("\n") !== REFUSED.join("\n")) {
  console.error(
    `keyframes-clip-move: the planted files read wrong:\n${planted.join("\n")}\nwant:\n${REFUSED.join("\n")}`
  );
  process.exit(1);
}

const files = repoFiles(["apps", "packages", "site"]).filter((file) =>
  SHEET.test(file)
);
const found = files.flatMap((file) =>
  cutsAndMoves(file, readFileSync(join(ROOT, file), "utf8"))
);
if (found.length > 0) {
  console.error(
    "A @keyframes that cuts (clip-path) and moves (transform, translate, scale, rotate) at once: Chromium kills the renderer once a later move displaces it. Animate the cut in a @keyframes of its own, on the same timing:"
  );
  for (const one of found) {
    console.error(`  ${one}`);
  }
  process.exit(1);
}
console.log(
  `keyframes-clip-move: ${files.length} file(s), no @keyframes cuts and moves at once`
);
