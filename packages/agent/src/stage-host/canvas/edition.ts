/**
 * Which edition of the project's files (core `EDITION_META`) a live document
 * draws, against the saves its stage has taken since: the one rule that keeps an
 * open design from standing on code its files have left behind, for a states
 * file's canvas (runtime.ts) and a design folder's (pages.ts). Whatever kept
 * an edit from the document (a connection that dropped or never opened, an
 * update that never finished, a stage started again, a page that slept), a
 * file it draws was saved after its edition then, and it gives its place to
 * one opened now.
 */
import { readWithin } from "@cawco/core/bounded";
import {
  BEHIND_PATH,
  STAGE_READY_MS,
  type StageBehind,
} from "@cawco/core/stage";

/** What a live document says of itself, as its stage's updates reach it (host.ts `followsEdition`). */
export interface DrawnEdition {
  /** Its page hears its updates from here on; whether some came before, which its section is still to be read afresh for. */
  heard: () => boolean;
  /** Its connection to its stage dropped: no update reaches it any more. */
  lost: () => boolean;
  /** The one it was served at, or the last its stage's updates have brought it to since. */
  now: () => number;
  /** The stage found its files unchanged up to edition `at`: it draws that one. */
  reached: (at: number) => void;
}

/** How often a page whose ask the stage never answered asks whether it answers again: Vite's client pings a restarted server each second (its `waitForSuccessfulPing`). */
const STAGE_PING_MS = 1000;
/** How long a small ask of the stage may go unanswered before it is asked anew: a request that never ends is one of the ways an edit is lost. Ours. */
const ANSWERS_MS = 10_000;
/** How long an edit may take to reach a page from its stage, its new modules fetched over a slow link among it, before the document that lacks it is taken to have missed it. Ours. */
const APPLIES_MS = 3000;
/** How often such a wait looks. */
const APPLIES_LOOK_MS = 100;

const waited = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** What `address` answers, read by `read`; null where it refused, or didn't answer in {@link ANSWERS_MS}. */
async function asked<T>(
  address: string,
  read: (answer: Response) => Promise<T>,
  headers?: HeadersInit
): Promise<T | null> {
  try {
    const came = await readWithin(ANSWERS_MS, async (signal) => {
      const answer = await fetch(address, {
        cache: "no-store",
        headers,
        signal,
      });
      return answer.ok ? await read(answer) : null;
    });
    return came.kind === "answered" ? came.value : null;
  } catch {
    // Away: starting again, or the page's way to it was let go.
    return null;
  }
}

/**
 * Settles once the stage serving the page at `base` answers: Vite's own
 * ping, an HTTP ask with `Accept: text/x-vite-ping` that its server
 * answers 204 (`viteHMRPingMiddleware`) in front of every other route.
 */
export async function stageAnswers(base: string): Promise<void> {
  while (
    !(await asked(`${base}/`, () => Promise.resolve(true), {
      accept: "text/x-vite-ping",
    }))
  ) {
    await waited(STAGE_PING_MS);
  }
}

/** Whether what a page at `base` draws at `edition` of states files `files` is behind them, once its stage answers: one that is away is waited for, and one that is there and still doesn't say is `unsaid`. */
async function behindIn(
  base: string,
  edition: number,
  files: readonly string[],
  unsaid: () => void
): Promise<StageBehind> {
  const query = new URLSearchParams([
    ["edition", String(edition)],
    ...files.map((one) => ["file", one]),
  ]);
  /** The stage has answered since it was last asked in vain. */
  let answers = false;
  for (;;) {
    const said = await asked(
      `${base}${BEHIND_PATH}?${query}`,
      async (answer): Promise<StageBehind> => await answer.json()
    );
    if (said) {
      return said;
    }
    if (answers) {
      unsaid();
    }
    await waited(STAGE_PING_MS);
    await stageAnswers(base);
    answers = true;
  }
}

/** The document a page draws in now; `gone`, once another stands or comes in its place. */
interface Standing {
  edition: DrawnEdition;
  /** The states files it draws; none for a design folder's page. */
  files: readonly string[];
  gone: () => boolean;
}

/** Whether document `on`, at edition `drawn`, moves on from it by itself within {@link APPLIES_MS}: an update reaches it, or another takes its place. One whose connection dropped does neither. */
async function movedOn(
  { edition, gone }: Standing,
  drawn: number
): Promise<boolean> {
  const over = performance.now() + APPLIES_MS;
  const moved = () => gone() || edition.now() !== drawn;
  while (!(moved() || edition.lost()) && performance.now() < over) {
    await waited(APPLIES_LOOK_MS);
  }
  return moved();
}

/**
 * What brings the page at `base` level with its stage, settled once it is:
 * the live document that `standing` answers (null for a build's, or one of a
 * machine whose agent is from before 0.1.24, which says no edition) left as
 * it is while it keeps up, else, with its connection dropped or with its files saved since and none of that
 * reaching it for {@link APPLIES_MS}, `renew`ed. Asked while it runs, it runs once more:
 * what it compares may be from before that ask. Asked by itself as the page
 * is seen again, after a tab in the background or a machine asleep. Who asks
 * hears (`behind`) that the page is behind as soon as that is known, or can't
 * be though its stage is there.
 */
export function leveler(
  base: string,
  standing: () => Promise<Standing | null>,
  renew: () => Promise<void>
): (behind?: () => void) => Promise<void> {
  let running: Promise<void> | undefined;
  let next: Promise<void> | undefined;
  /** Who asked for the run after this one. */
  let asking: (() => void)[] = [];

  const once = async (behind: () => void): Promise<void> => {
    const on = await standing();
    if (!on) {
      return;
    }
    const { edition, files, gone } = on;
    if (edition.lost() && document.visibilityState === "hidden") {
      // Opened anew as it is seen again, never behind the back of whoever left it.
      return;
    }
    // Followed edition by edition: with an agent saving again and again the stage is ahead at every look, and a page that keeps up is left as it stands.
    while (!gone()) {
      const drawn = edition.now();
      const said = await behindIn(base, drawn, files, behind);
      if (said.behind) {
        behind();
      } else if (!edition.lost()) {
        edition.reached(said.edition);
        return;
      }
      if (await movedOn(on, drawn)) {
        continue;
      }
      // One that never comes, a request of it unanswered, holds up no later ask: the next edit opens another.
      const came = await readWithin(STAGE_READY_MS, () => renew());
      if (came.kind === "unanswered") {
        throw new Error("the design's newer page never came");
      }
      return;
    }
    // The one that comes in its place is opened since.
    await standing();
  };

  const level = (behind?: () => void): Promise<void> => {
    if (running) {
      asking.push(behind ?? (() => undefined));
      next ??= running
        .catch(() => undefined)
        .then(() => {
          const told = asking;
          asking = [];
          next = undefined;
          return level(() => {
            for (const one of told) {
              one();
            }
          });
        });
      return next;
    }
    let told = false;
    running = once(() => {
      if (!told) {
        told = true;
        behind?.();
      }
    }).finally(() => {
      running = undefined;
    });
    return running;
  };

  const seen = () => {
    level().catch((error: unknown) => {
      console.warn("[cawco] the design didn't come level:", error);
    });
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      seen();
    }
  });
  window.addEventListener("pageshow", ({ persisted }) => {
    if (persisted) {
      seen();
    }
  });
  return level;
}
