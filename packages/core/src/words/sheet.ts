import { commonWords } from "./common";

/**
 * What a sheet's pane says of its stage (live components, core stage.ts):
 * the project's own dev toolchain (Vite, Astro or Nuxt), which the daemon
 * runs in the workspace. The
 * dashboard's preview pane and the app's preview read these; `bun run words`
 * writes them into the app as `Words.Sheet` (CawCoCore/Words.generated.swift).
 */
export const sheetWords = {
  /** The notice when a page's sheet was longer than the pane takes: `what` lists each cut, like "100 of 150 stories". */
  sheetCut: (what: string) =>
    `This page's sheet was longer than the pane takes, so it shows ${what}.`,
  /** The notice's second sentence when names were over the bound: how many, and the bound. */
  namesCut: (count: number, max: number) =>
    `${count} ${count === 1 ? "name" : "names"} over ${max} characters ${count === 1 ? "was" : "were"} cut.`,
  /** One cut in that list. */
  sheetCutOf: (kept: number, of: number, what: string) =>
    `${kept} of ${of} ${what}`,
  /** The notice when a page's thumbnail was too large for the pane to take. */
  pictureTooLarge:
    "The page's picture was too large to take, so it was not kept.",
  /** The loading cover's line while the stage first starts. */
  starting: (dir: string) => `Starting the dev server in ${dir}…`,
  /** The cover's line while a sleeping stage starts again. */
  waking: "Waking…",
  /** The cover's line while the stage serves and nothing of the design is drawn yet. */
  compiling: "Compiling…",
  /** The pane's line while a design's live page is on its way: over its last build, or its cover where it has none. */
  liveLoading: "Loading the live design…",
  /** Beside it, how long that usually takes where its stage starts or wakes first. */
  usualStart: "Under a minute",
  /** Beside it, how long that usually takes once its stage serves. */
  usualDraw: "Under 20 s",
  /** In their place once the wait has outlasted that, beside Try again. */
  late: "Taking longer than usual",
  /** Among the tools over a design whose drawing is older than its code now. */
  older: "Older version",
  /** Its tooltip where that code doesn't build. */
  olderWhy: "The newest version doesn't build yet.",
  /** Its tooltip where its files have changed since and that isn't drawn here. */
  olderMoved: "Its files have changed since.",
  /** The same where nobody can say it: its stage is out of reach, or nothing says what it was built from. */
  olderUnsure: "Its files may have changed since.",
  /** The app's compile error card's title (SheetStage.swift), before the error's `file:line:column`. The web's frame says its own failures (stage-host canvas). */
  errorTitle: "Doesn't compile:",
  /** The app's card's foot (SheetStage.swift): how many errors stand besides the first, and what happens next. */
  errorNext: (more: number) =>
    `${more > 0 ? `${more} more besides. ` : ""}The session is told; the sheet redraws once it compiles.`,
  /** Where the page would be, when the stage did not start or failed its restarts. */
  downTitle: (dir: string) => `The stage for ${dir} didn't start`,
  /** Each dev toolchain a sheet's stage runs (core stage.ts `StageToolchain`), by its own name. */
  toolchains: { vite: "Vite", astro: "Astro", nuxt: "Nuxt", tune: "Tune" },
  /** A tune-only stage's answer to anything but Tune (agent stage-host `serveTune`): its project has no toolchain a sheet runs on. */
  tuneOnly:
    "This project has no Vite, Astro or Nuxt toolchain, so its stage runs Tune alone and draws no sheet or canvas.",
  /** The line under it, in plain words, its toolchain by its name in `toolchains`; the stage's own words stand under Show details. */
  downLine: (toolchain: string) =>
    `${toolchain} stopped before it served the canvas. Try again starts it again.`,
  /** A workspace preview's server (`serve`), run the same way: the cover's line while it starts. */
  serverStarting: "Starting the server…",
  /** Where its page would be, when the server did not start or stopped. */
  serverDownTitle: (port: number) => `The server on port ${port} isn't running`,
  /** The line under it, in plain words; the server's own words stand under Show details. */
  serverDownLine: "It stopped before it answered. Try again starts it again.",
  /** The stage's refusal where the machine's PATH has no bun (agent user-bun.ts), and how to get it (bun.com/docs/installation). */
  noBun:
    "A sheet's stage runs on this machine's own bun, and its PATH has none, so it can't start: install it with `curl -fsSL https://bun.com/install | bash` (bun.com/docs/installation), then call again.",
  /** Where the page would be, when part of a design's build never came, beside Try again. */
  buildNotLoadedTitle: "The design didn't load",
  buildNotLoadedLine: "Part of it never arrived.",
  /** Where the page would be, when the stage stood on its way past the time it is given to serve (core `STAGE_READY_MS`) and the canvas never drew. */
  neverDrawnTitle: "The canvas couldn't be drawn",
  /** The line under it, in plain words: how long it was given, then the two ways out; the stage's own words stand under Show details. */
  neverDrawnLine: (seconds: number) =>
    `The stage never answered within ${seconds}s. Try again starts it again, or remove the canvas.`,
  /** The way out besides Try again: the canvas leaves the panel, once asked in place. */
  remove: "Remove",
  removeTitle: (name: string) => `Remove ${name}?`,
  removeBody:
    "It leaves the panel, with its pins. Its states file stays, and the session can open it again.",
  removeConfirm: "Remove canvas",
  removing: "Removing…",
  tryAgain: commonWords.tryAgain,
  /** Try again's words while the stage starts again. */
  tryingAgain: "Starting…",
};
