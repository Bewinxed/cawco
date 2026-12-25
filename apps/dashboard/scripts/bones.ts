/**
 * Captures the kit's skeletons (SkeletonOf) at build time: starts this
 * dashboard's `vite dev` on a free port, opens /dev/bones (every piece drawn
 * by its fixture) in headless Chromium, and stops the server. The pieces
 * are read in parallel, as many at once as the machine has cores
 * (`availableParallelism`), each piece under each viewport on a fresh page
 * of its own: read in one page, one viewport after another, the whole set
 * took 23 to 49 minutes.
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
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import { repoFiles } from "../../../scripts/lib/repo-files";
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
const COMPONENT_OR_SCRIPT = /\.(?:svelte|ts)$/u;
mkdirSync(out, { recursive: true });
for (const file of repoFiles(["src"], root).filter((path) =>
  COMPONENT_OR_SCRIPT.test(path)
)) {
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
// off give about 240 a second. Running every compositor stage before each
// draw besides gave 43,000 on a blank page, but no frame at all on the
// views editor's (its reply field's autosize waits a frame, which never
// came), so it is left off.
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
  args: ["--disable-frame-rate-limit", "--disable-gpu-vsync"],
});
/** The page every piece is drawn on. */
const BENCH = new URL("dev/bones", origin).href;

/** One of {@link VIEWPORTS}, by its place in it. */
type Viewport = (typeof VIEWPORTS)[number];

/**
 * How many pages load at once. The dev server answers each page's
 * thousand-odd module requests: every page loading at once (one a core)
 * kept each past its 30 seconds, and one at a time the loads, not the
 * reads, took most of the run.
 */
const LOADS_AT_ONCE = 6;
/** The loads under way, and those waiting for one of them to end. */
let loads = 0;
const waiting: (() => void)[] = [];

/** A page of /dev/bones under `viewport` drawing `drawn` (every piece where none is named), opened once fewer than {@link LOADS_AT_ONCE} others are loading. */
async function openBench(
  viewport: Viewport,
  drawn: readonly string[] = []
): Promise<Page> {
  if (loads >= LOADS_AT_ONCE) {
    await new Promise<void>((go) => waiting.push(go));
  }
  loads += 1;
  try {
    return await loadBench(viewport, drawn);
  } finally {
    loads -= 1;
    waiting.shift()?.();
  }
}

/** How long a page stands with nothing in it changing before it is read: a piece that draws once something it loads has landed (Caw's canvas, a frame after Rive's runtime) has drawn by then. */
const STILL_MS = 500;

/** A page of /dev/bones under `viewport` drawing `drawn`, its capture installed, its fonts and pictures loaded and nothing in it changing. */
async function loadBench(
  viewport: Viewport,
  drawn: readonly string[]
): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: viewport.viewport, height: 900 },
    hasTouch: viewport.touch,
  });
  const address = new URL(BENCH);
  if (drawn.length) {
    address.searchParams.set("pieces", drawn.join(","));
  }
  await page.goto(address.href, {
    waitUntil: "networkidle",
  });
  await page.waitForFunction(() => window.__bonesCapture !== undefined);
  // Its fonts, its pictures, and then nothing in it changing for
  // STILL_MS: a piece read before what it loads has drawn draws no bone for
  // it (Caw on the empty board).
  const stood = await page.evaluate(async (still) => {
    await document.fonts.ready;
    // A lazy picture out of view never loads, so its decode never ends.
    await Promise.all(
      [...document.images]
        .filter((one) => one.loading !== "lazy")
        .map((one) => one.decode().catch(() => undefined))
    );
    return await new Promise<boolean>((done) => {
      const watch = new MutationObserver(() => {
        clearTimeout(quiet);
        quiet = setTimeout(landed, still);
      });
      const landed = () => {
        watch.disconnect();
        clearTimeout(never);
        done(true);
      };
      let quiet = setTimeout(landed, still);
      const never = setTimeout(() => {
        watch.disconnect();
        clearTimeout(quiet);
        done(false);
      }, still * 10);
      watch.observe(document.body, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      });
    });
  }, STILL_MS);
  if (!stood) {
    console.error(`bones: ${drawn.join(", ")} kept changing`);
  }
  const holds = await page.evaluate(
    (query) => query === null || matchMedia(query).matches,
    viewport.media
  );
  if (!holds) {
    throw new Error(`The capture's page does not match ${viewport.media}`);
  }
  return page;
}

/** Whether the command line asks for the piece named `name`: each piece named, with its empty state; every piece where none is named. */
const asked = (name: string): boolean =>
  named.length === 0 ||
  named.some((one) => name === one || name === `${one}.empty`);

try {
  // The pieces on the page, as its boxes name them.
  const first = await openBench(VIEWPORTS[0]);
  const pieces = (
    await first.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-bones-piece]")].map(
        (box) => box.dataset.bonesPiece ?? ""
      )
    )
  ).filter((name) => name !== "" && asked(name));
  await first.close();
  const missing = named.filter((one) => !pieces.includes(one));
  if (missing.length) {
    throw new Error(
      `No fixture on /dev/bones is named ${missing.map((n) => `"${n}"`).join(", ")}`
    );
  }
  // Every piece under every viewport, a viewport's pieces together, so a
  // page reads one viewport's pieces until they run out.
  const jobs = VIEWPORTS.flatMap((_, k) => pieces.map((name) => ({ k, name })));
  const read: Record<string, PieceCapture>[] = VIEWPORTS.map(() => ({}));
  /**
   * One page at a time of the pool's: the next piece, each on a page of its
   * own, so what a piece reads never hangs on which pieces a page read
   * before it (views-editor drew other layers after other pieces' sweeps).
   */
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const viewport = VIEWPORTS[job.k];
      if (!viewport) {
        continue;
      }
      const page = await openBench(viewport, [job.name]);
      try {
        Object.assign(
          read[job.k] ?? {},
          await page.evaluate(
            async ([a, b, name]) =>
              (await window.__bonesCapture?.(a, b, [name])) ?? {},
            [NARROWEST, viewport.to, job.name] as const
          )
        );
      } finally {
        await page.close();
      }
    }
  };
  // One page a core: each reads its piece on its own renderer's thread.
  const pages = Math.max(1, Math.min(availableParallelism(), jobs.length));
  await Promise.all(Array.from({ length: pages }, worker));
  const desk = read.at(-1) ?? {};
  // In the page's order, whichever page read each piece first.
  for (const name of pieces) {
    const wide = desk[name];
    if (!wide) {
      continue;
    }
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
