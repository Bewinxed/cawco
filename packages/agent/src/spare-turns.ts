/**
 * Work nobody waits on that keeps a browser busy for minutes, done in what
 * the machine has to spare: the walk between a design's stories
 * (stage-steady.ts). It is done a turn at a time. A turn begins only while
 * one of the machine's heavy-work slots (core heavy-slots.ts) stands free with nobody
 * in line for one, and nobody waits on this daemon's own work on a design
 * ({@link waitedOn}); it holds that slot, and a Chromium of its own that is
 * given what nobody else asks for (chromium.ts `LEAST`), so no read a person or an agent waits on shares a browser
 * with it. As soon as either changes the turn is told to give way, and the
 * rest waits for the next. One such work goes on at a time.
 *
 * On a machine that runs off its battery none is begun but what somebody
 * asked for.
 */
import {
  machinePlace,
  type SlotLease,
  slotsWaitedFor,
  spareSlot,
} from "@cawco/core/heavy-slots";
import { HOUR_MS } from "@cawco/core/time";
import { Semaphore } from "effect";
import type { Browser } from "playwright-core";
import { onBattery } from "./battery";
import { launchChromium } from "./chromium";
import { runPromise } from "./daemon-runtime";
import { fromPromise } from "./rejected";

/** How often work without a turn looks for one. Our call. */
const LOOK_MS = 2000;
/** How long after a turn that ended itself, the machine too busy for its work, the next is looked for. Our call. */
const CALMER_MS = 60_000;
/** The longest it is tried before it is left for another time. Our call: as long as a run waits in the line. */
const TRIED_MS = HOUR_MS;

/** How many of this daemon's answers on a design somebody waits on now. */
let waiting = 0;

/** `run`, which a person or an agent waits on: spare work gives way to it. */
export async function waitedOn<T>(run: () => Promise<T>): Promise<T> {
  waiting += 1;
  try {
    return await run();
  } finally {
    waiting -= 1;
  }
}

/** A turn: its browser, and whether it is to end now, asked between two pieces of its work. */
export interface SpareTurn {
  browser: Browser;
  givesWay: () => boolean;
}

/** One work at a time. */
const room = Semaphore.makeUnsafe(1);

/** A slot for `who` as soon as one is to spare; null where `goesOn` says no before then, or it is `end`. */
async function spared(
  who: string,
  end: number,
  goesOn: () => Promise<boolean>
): Promise<SlotLease | null> {
  while (Date.now() < end && (await goesOn())) {
    const lease = waiting === 0 ? spareSlot(machinePlace(), who) : null;
    if (lease) {
      return lease;
    }
    await Bun.sleep(LOOK_MS);
  }
  return null;
}

/**
 * `turn` run in one turn after another until it answers true, that all of it
 * is done; whether it was. It isn't where nobody `wanted` it any more, where
 * {@link TRIED_MS} went by, or where the machine runs off its battery and
 * nobody `asked` for it. `missing`: the refusal where the
 * machine has no Chromium.
 */
export const inSpareTurns = (
  who: string,
  {
    asked,
    missing,
    sandbox,
    wanted,
  }: {
    asked: boolean;
    missing: string;
    /** Chromium's own sandbox: the daemon's rule unless the caller knows its own. */
    sandbox?: boolean | undefined;
    wanted: () => Promise<boolean>;
  },
  turn: (given: SpareTurn) => Promise<boolean>
): Promise<boolean> => {
  const goesOn = async () =>
    (await wanted()) && (asked || !(await onBattery()));
  const work = async () => {
    const end = Date.now() + TRIED_MS;
    for (;;) {
      const lease = await spared(who, end, goesOn);
      if (!lease) {
        return false;
      }
      let calm = 0;
      try {
        const browser = await launchChromium(missing, sandbox, "least");
        try {
          const givesWay = () => waiting > 0 || slotsWaitedFor(machinePlace());
          if (await turn({ browser, givesWay })) {
            return true;
          }
          calm = givesWay() ? 0 : CALMER_MS;
        } finally {
          await browser.close().catch(() => undefined);
        }
      } finally {
        lease.release();
      }
      await Bun.sleep(calm);
    }
  };
  return runPromise(room.withPermits(1)(fromPromise(work)));
};
