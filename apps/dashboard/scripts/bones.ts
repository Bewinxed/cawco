/**
 * Captures the kit's skeletons (SkeletonOf) at build time: starts this
 * dashboard's `vite dev` on a free port, opens /dev/bones (every piece drawn
 * by its fixture) in headless Chromium, and stops the server.
 *
 * A piece's layout depends on its box's width and on the viewport's media
 * (a row's least height is 44px under a phone's width or a coarse pointer
 * and 40px on a desk, whatever its box), so it is read under three
 * viewports, each in boxes of every width (VIEWPORTS below). The page's
 * capture (routes/dev/bones/capture.ts) sweeps each box a px at a time with
 * boneyard's snapshot, and answers each piece's layers,
 * the widths where its layout changes, captured at both ends, with how its
 * runs of words and its list rows grow. Where a viewport's reading draws the
 * piece as the desk's does at every width it reads, the desk's alone is
 * kept. Each piece is written to src/lib/components/ui/skeleton/bones/
 * `<name>.bones.json`, which is committed, its name in it, with
 * `<name>.bones.d.json.ts` beside it, which types it as draw.ts's
 * `PieceBones` for the screen that imports it (TypeScript's
 * `allowArbitraryExtensions`): the screen imports its piece's file itself,
 * so a piece's bones load with the screen that draws it and nothing else.
 *
 * A screen may import a piece's bones before they are first captured (a
 * fixture on /dev/bones drawing a screen that holds another piece's
 * SkeletonOf): before the page opens, each `*.bones.json` the source
 * imports that is not there yet is written empty (no layers), so the page
 * loads, and the capture writes it whole if it is asked for.
 *
 *   bun run bones                  every piece on /dev/bones (from apps/dashboard)
 *   bun run bones <name>...        only the pieces named, each with its
 *                                  empty state (`<name>.empty`) where it has
 *                                  one; every other piece's bones stay as
 *                                  committed
 *
 * Its Chromium is the one the repo's playwright-core drives, fetched by
 * that same package (`bunx playwright-core install chromium`) the first
 * time this machine lacks it.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Glob } from "bun";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import type {
  CaptureSet,
  PieceBones,
} from "../src/lib/components/ui/skeleton/bones/draw.ts";
import type { PieceCapture } from "../src/routes/dev/bones/capture.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = `${root}src/lib/components/ui/skeleton/bones/`;

/** The phone breakpoint (theme.css `--breakpoint-phone`). */
const PHONE = 640;
/** The narrowest box a piece is drawn in, unless its fixture names its own (Piece.svelte `narrowest`). */
const NARROWEST = 240;
/** The widest box read; a layer still open there runs on past it. */
const WIDEST = 1600;

/**
 * The viewports a piece is read under, each in boxes of every width it can
 * hold: the theme's phone tokens stand under a phone's width or a coarse
 * pointer (theme.css, `(pointer: coarse), (width < 640px)`), and a media
 * query (`width`, `pointer`) can tell all three apart where a box's width
 * cannot. A phone and a tablet are touch screens, so a coarse pointer. The
 * desk's reading holds wherever neither other's media does.
 */
const VIEWPORTS = [
  {
    media: `(width < ${PHONE}px)`,
    viewport: PHONE - 1,
    touch: true,
    to: PHONE - 1,
  },
  {
    media: `(pointer: coarse) and (width >= ${PHONE}px)`,
    viewport: WIDEST,
    touch: true,
    to: WIDEST,
  },
  { media: null, viewport: WIDEST, touch: false, to: WIDEST },
] as const;

/** The pieces named on the command line; none names every piece. */
const named = process.argv.slice(2);

/** Writes a piece's bones, and the declaration that types them for the screen importing them. */
function writeBones(bones: PieceBones): void {
  writeFileSync(`${out}${bones.name}.bones.json`, `${JSON.stringify(bones)}\n`);
  const typed = `${out}${bones.name}.bones.d.json.ts`;
  if (!existsSync(typed)) {
    writeFileSync(
      typed,
      `// Written by \`bun run bones\` (scripts/bones.ts): ${bones.name}.bones.json's type.\nimport type { PieceBones } from "./draw.js";\n\ndeclare const bones: PieceBones;\nexport default bones;\n`
    );
  }
}

/** Each piece's bones the source imports, by name: an import at a line's start. */
const BONES_IMPORT =
  /^\s*import\s+\w+\s+from\s+["'][^"']*\/bones\/([\w.-]+)\.bones\.json["']/gmu;
mkdirSync(out, { recursive: true });
for await (const file of new Glob("src/**/*.{svelte,ts}").scan(root)) {
  const text = await Bun.file(`${root}${file}`).text();
  for (const [, name] of text.matchAll(BONES_IMPORT)) {
    if (name && !existsSync(`${out}${name}.bones.json`)) {
      writeBones({ name, least: 0, natural: 0, sets: [] });
    }
  }
}

const server = await createServer({
  configFile: `${root}vite.config.ts`,
  root,
  logLevel: "warn",
  server: { port: 0, strictPort: false, host: "127.0.0.1" },
});
await server.listen();
const origin = server.resolvedUrls?.local[0];
if (!origin) {
  await server.close();
  throw new Error("vite dev started but named no local address");
}

// The full browser in its new headless mode, not Playwright's headless
// shell: the shell lays text out narrower (the session card's paragraph
// 387px against 391.5px), which moved every place a line wraps. Its frames
// unthrottled: a piece that settles a frame after each width (Piece
// `settle`) waits for frames at every width it is read at, which at the
// display's 60 a second took minutes a piece. The frame rate limit and vsync
// off are not enough in the new headless mode (59 frames a second
// measured); with every compositor stage run before each draw, it gave
// 43,000.
// The installer is playwright-core's own: `bunx playwright` ran another
// package's Playwright (boneyard-js's), whose Chromium revision this
// playwright-core did not launch when the two versions parted.
if (!existsSync(chromium.executablePath())) {
  const fetched = Bun.spawnSync(
    ["bun", "x", "playwright-core", "install", "chromium"],
    { cwd: root, env: process.env, stdout: "inherit", stderr: "inherit" }
  );
  if (fetched.exitCode !== 0) {
    throw new Error(
      `bones: playwright-core could not install its Chromium (exit ${fetched.exitCode})`
    );
  }
}
const browser = await chromium.launch({
  channel: "chromium",
  args: [
    "--disable-frame-rate-limit",
    "--disable-gpu-vsync",
    "--run-all-compositor-stages-before-draw",
  ],
});
try {
  const read: Record<string, PieceCapture>[] = [];
  for (const { media, viewport, touch, to } of VIEWPORTS) {
    const page = await browser.newPage({
      viewport: { width: viewport, height: 900 },
      hasTouch: touch,
    });
    const address = new URL("dev/bones", origin);
    if (named.length) {
      address.searchParams.set("pieces", named.join(","));
    }
    await page.goto(address.href, {
      waitUntil: "networkidle",
    });
    await page.waitForFunction(() => window.__bonesCapture !== undefined);
    await page.evaluate(() => document.fonts.ready);
    const holds = await page.evaluate(
      (query) => query === null || matchMedia(query).matches,
      media
    );
    if (!holds) {
      throw new Error(`The capture's page does not match ${media}`);
    }
    read.push(
      await page.evaluate(
        async ([a, b]) => (await window.__bonesCapture?.(a, b)) ?? {},
        [NARROWEST, to] as const
      )
    );
    await page.close();
  }
  const desk = read.at(-1) ?? {};
  const missing = named.filter((name) => !(name in desk));
  if (missing.length) {
    throw new Error(
      `No fixture on /dev/bones is named ${missing.map((n) => `"${n}"`).join(", ")}`
    );
  }
  for (const [name, wide] of Object.entries(desk)) {
    // A viewport that draws the piece as the desk does at every width it
    // reads adds nothing: the desk's reading holds there too.
    const sets: CaptureSet[] = VIEWPORTS.flatMap(({ media }, k) => {
      const own = read[k]?.[name];
      const alike =
        media !== null &&
        own?.digests.every((digest, i) => digest === wide.digests[i]);
      return own && !alike
        ? [{ media, breakpoints: own.breakpoints, layers: own.layers }]
        : [];
    });
    const bones: PieceBones = {
      name,
      least: wide.least,
      natural: wide.natural,
      sets,
    };
    writeBones(bones);
    // Each layer, then its wraps' first widths in brackets.
    const layers = sets
      .map(
        (set) =>
          `${set.media ?? "desk"}: ${set.layers
            .map(
              (l) =>
                `${l.from}-${l.to}${l.wraps?.length ? ` [${l.wraps.map((w) => w.from).join(" ")}]` : ""}`
            )
            .join(", ")}`
      )
      .join("; ");
    console.log(`${name}  ${layers}`);
  }
} finally {
  await browser.close();
  await server.close();
}
