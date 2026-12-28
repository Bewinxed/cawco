/**
 * The Chromium the local host downloads on a machine that has none: the
 * revision this build's Playwright pins, by Playwright's own installer
 * (`playwright-core/cli.js install chromium`), run on the bun this build runs
 * on, so the machine needs no Node. It goes in Playwright's own cache, where
 * everything else here that wants a Chromium finds it too (capabilities.ts
 * `browserExecutable`).
 *
 * And why a Chromium didn't start, where the person can put it right
 * ({@link notStarted}): what they do, with the command that does it.
 */
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { makeJoin } from "@cawco/core/effect/join";
import { machineLabel } from "@cawco/core/machine-names";
import { packageFolder } from "@cawco/core/published-package";
import { runLive } from "@cawco/core/run-captured";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { browserStartWords } from "@cawco/core/words/browser";
import { packageInstall } from "@cawco/core/workspace-needs";
import { Schema } from "effect";
import { allowByAppArmor, appArmorRestricts } from "../boundary/host-needs";
import { BUN_SCRIPT_ENV, bunScriptRuntime } from "../bun-runtime";
import { PLAYWRIGHT_WHOLE } from "../capabilities";
import { resolveBin, toolEnv } from "../tools";

/** A browser that didn't start for something the person can put right: `next`, what they do. */
export class BrowserNotStarted extends Schema.TaggedError<BrowserNotStarted>()(
  "BrowserNotStarted",
  {
    message: Schema.String,
    next: Schema.Struct({
      command: Schema.optional(Schema.String),
      words: Schema.String,
    }),
  }
) {}

/** This machine, as the person's screens name it. */
const here = (): string => machineLabel(hostname());

/** `cli.js …args` of this build's Playwright, as argv and environment. */
const playwright = (...args: string[]) => ({
  argv: [
    bunScriptRuntime(),
    join(packageFolder("playwright-core", import.meta.dir), "cli.js"),
    ...args,
  ],
  env: {
    ...toolEnv(),
    ...BUN_SCRIPT_ENV,
    // Another Playwright's browsers in the same cache are its own to clear.
    PLAYWRIGHT_SKIP_BROWSER_GC: "1",
  },
});

/** A progress line of the installer's, `|■■■   |  40% of 206.2 MiB`. */
const PERCENT = /\|\s*(\d{1,3})% of /u;

/** A Playwright revision's folder in its cache, up to its name, which the next one replaces. */
const REVISION = /^.*\/chromium-\d+(?=\/)/u;

/** The Chromium this build's Playwright pins, and whether all of it is here. */
export const pinnedChromium = async (): Promise<{
  executable: string;
  whole: boolean;
}> => {
  const { chromium } = await import("playwright-core");
  const executable = chromium.executablePath();
  const folder = REVISION.exec(executable)?.[0];
  return {
    executable,
    whole: folder !== undefined && existsSync(join(folder, PLAYWRIGHT_WHOLE)),
  };
};

/** What the installer says went wrong: a line of its `Error: …` that names a cause, not the step that failed for it. */
const SAID = /^error:\s*(?!Failed to download|Download failure)(.+)$/iu;

/** Why the disk took no more, as Node words it. */
const NO_ROOM = /ENOSPC|no space left/iu;

/** The first line of `output` that says why, else its last. */
const whyOf = (output: string): string => {
  const lines = output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return (
    lines.flatMap((line) => SAID.exec(line)?.[1] ?? [])[0] ??
    lines.at(-1) ??
    "it said nothing"
  );
};

/** Who hears how far the download is: every start that waits on it. */
const hearing = new Set<(percent: number) => void>();
/** The one download of the machine's Chromium, shared by every browser that waits on it. */
const downloads = makeJoin<"chromium", void>();

const download = async (): Promise<void> => {
  const startedAt = performance.now();
  let at = 0;
  // Its headless shell is Playwright's tests' alone: the local host runs the full Chromium.
  const { argv, env } = playwright("install", "--no-shell", "chromium");
  const ran = await runLive(argv, {
    env,
    line: (text) => {
      const percent = Number(PERCENT.exec(text)?.[1] ?? 0);
      // The small parts after Chromium itself count from 0 again.
      if (percent > at) {
        at = percent;
        for (const heard of hearing) {
          heard(at);
        }
      }
    },
  });
  switch (ran.kind) {
    case "answered": {
      const { code, stderr, stdout } = ran.value;
      // The parts after Chromium are for recording Playwright's own tests: one that didn't come takes nothing from the browser.
      if (code !== 0 && !(await pinnedChromium()).whole) {
        const why = whyOf(`${stderr}\n${stdout}`);
        throw new BrowserNotStarted({
          message: why,
          next: {
            words: NO_ROOM.test(why)
              ? browserStartWords.noRoom(here())
              : browserStartWords.notDownloaded(here()),
          },
        });
      }
      console.info(
        `[browser] Chromium downloaded in ${((performance.now() - startedAt) / 1000).toFixed(1)} s`
      );
      return;
    }
    case "unanswered":
      throw new BrowserNotStarted({
        message: `The download stopped at ${at}% and nothing more came for ${secondsOf(ran.after)} s.`,
        next: { words: browserStartWords.notDownloaded(here()) },
      });
    default:
      unhandled("read", ran);
  }
};

/** The machine's Chromium downloaded, `heard` told each percent of the way; a download under way is joined. */
export const downloadChromium = async (
  heard: (percent: number) => void
): Promise<void> => {
  hearing.add(heard);
  heard(0);
  try {
    await downloads.runPromise("chromium", download);
  } finally {
    hearing.delete(heard);
  }
};

/** The loader's word on a library Chromium is linked to that the machine lacks. */
const LIBRARY_MISSING =
  /error while loading shared libraries: ([^:]+): cannot open shared object file/u;
/** Chromium's own last word where nothing lets it make its sandbox (content/browser/zygote_host/zygote_host_impl_linux.cc). */
const NO_SANDBOX = "No usable sandbox!";
/** A package the installer's dry run lists as missing. */
const MISSING_PACKAGE = /^ {2}(\S+)$/gmu;

/**
 * The command that installs what Chromium is linked to: on apt, which ships
 * those libraries under names that differ by release, the ones Playwright's
 * dry run finds missing; elsewhere the distribution's own Chromium, whose
 * package brings them all. None where neither can say.
 */
const librariesCommand = async (): Promise<string | undefined> => {
  if (!resolveBin("apt-get")) {
    return packageInstall(["chromium"]);
  }
  const { argv, env } = playwright("install-deps", "--dry-run", "chromium");
  const ran = await runLive(argv, { env });
  const missing =
    ran.kind === "answered"
      ? [...ran.value.stdout.matchAll(MISSING_PACKAGE)].map(
          ([, name = ""]) => name
        )
      : [];
  return missing.length > 0 ? packageInstall(missing) : undefined;
};

/** Why the Chromium at `executable`, whose output was `output`, didn't start: `said`, with what the person does where that is known. */
export const notStarted = async (
  executable: string,
  output: string,
  said: string
): Promise<Error> => {
  const library = LIBRARY_MISSING.exec(output)?.[1];
  if (library) {
    const command = await librariesCommand();
    return new BrowserNotStarted({
      message: said,
      next: command
        ? { command, words: browserStartWords.librariesMissing(here()) }
        : { words: browserStartWords.libraryMissing(here(), library) },
    });
  }
  if (output.includes(NO_SANDBOX) && appArmorRestricts()) {
    return new BrowserNotStarted({
      message: said,
      next: {
        // Every later revision's too, so this is run once.
        command: allowByAppArmor(
          "agent-chromium",
          executable.replace(REVISION, (folder) =>
            join(dirname(folder), "chromium-*")
          )
        ),
        words: browserStartWords.appArmor(here()),
      },
    });
  }
  return new Error(said);
};
