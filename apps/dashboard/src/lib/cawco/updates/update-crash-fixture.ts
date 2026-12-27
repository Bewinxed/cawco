/**
 * The parts' fleet (design-board fleet.ts) with a build that kept crashing on
 * build-box, for update-crash.stories.ts: gone back from, or (`stays`)
 * still running there. studio-mac runs the build before, or with `alone` is
 * not in the fleet.
 */
import type { BinaryUpdateState, BuildCrash } from "@cawco/core/binary-updates";
import { updatesWords } from "@cawco/core/words/updates";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { partsHub, seedParts } from "#lib/design-board/parts/fleet.js";
import { notices } from "../notices.svelte";
import { boardState, holdMachines } from "../stores/board.svelte";
import { updates } from "./updates.svelte";

const CRASHED = "0.1.26-nightly.10942+4be1f0a7c2";
const BEFORE = "0.1.26-nightly.10931+c07d5512ee";
const HOW = "exited with code 1";

interface Situation {
  alone?: boolean;
  autoUpdate?: boolean;
  part: BuildCrash["part"];
  stays?: BuildCrash["stays"];
}

const runs = (
  installedVersion: string,
  rest: Partial<BinaryUpdateState> = {}
): BinaryUpdateState => ({
  channel: "nightly",
  hostsHub: false,
  installedVersion,
  phase: "none",
  updatedAt: Date.now(),
  ...rest,
});

const crashedOn = ({ part, stays }: Situation): BinaryUpdateState => {
  const at = Date.now();
  const crash = { at, how: HOW, part, version: CRASHED };
  return stays
    ? runs(CRASHED, { crashed: { ...crash, stays }, phase: "installed" })
    : runs(BEFORE, {
        availableVersion: CRASHED,
        crashed: crash,
        error: updatesWords.keptCrashing(updatesWords.crashParts[part], HOW),
        failedVersion: CRASHED,
        landed: { at, outcome: "rolled-back", version: CRASHED },
        phase: "failed-rolled-back",
      });
};

/** The fleet stood in `situation`, every read of the hub answered as the parts' is. */
export const standCrash = async (situation: Situation): Promise<void> => {
  await standHub(partsHub);
  seedParts();
  const { alone = false, autoUpdate = true } = situation;
  holdMachines(
    boardState.machines
      .filter((row) => row.hostname === "build-box" || !alone)
      .map((row) => ({
        ...row,
        binaryUpdate:
          row.hostname === "build-box" ? crashedOn(situation) : runs(BEFORE),
      }))
  );
  updates.policy = { autoUpdate, channel: "nightly" };
  notices.adopt([]);
};
