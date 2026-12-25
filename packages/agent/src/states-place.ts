/**
 * Where a toolchain root's states files go, decided here alone (core
 * ui-mocks.ts names the two places): beside their components in a root whose
 * repository tracks one there, and in `.cawco/ui-mocks` in any other, whose
 * files the hub keeps. A root that was given its mock files from the hub
 * keeps them there, whatever a branch from before it still tracks.
 *
 * A canvas opened on a file at the other place is refused with the right
 * path ({@link misplacedStates}), and so is one name written at both, so an
 * agent that guessed wrong moves its file on its first call. Asked as a
 * canvas is made: a design already made draws from wherever its file stands
 * (stage-host/ui-mocks.ts `statesFileAt`).
 */
import { existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { STORY_FILE } from "@cawco/core/stage";
import {
  isUiMock,
  otherStatesName,
  UI_MOCKS_DIR,
  uiMockOf,
} from "@cawco/core/ui-mocks";
import { statesPlaceWords } from "@cawco/core/words/ui-mocks";
import { gitIn } from "./checkout-exclude";
import { uiMocksHere } from "./ui-mocks";

/** Where a root keeps its states files; undefined for one git cannot say, which may use either. */
type StatesPlace = "beside" | "folder" | undefined;

/** The states files under `root` that its repository tracks beside their components, a root nested in it left to itself (`nearest`, the toolchain root a folder is in). */
const tracksOne = async (
  root: string,
  nearest: (dir: string) => string | undefined
): Promise<boolean | undefined> => {
  const listed = await gitIn(root, [
    "ls-files",
    "-z",
    "--cached",
    "--",
    ":(glob)**/*.stories.*",
  ]);
  return listed
    ?.split("\0")
    .some(
      (file) =>
        STORY_FILE.test(file) &&
        !isUiMock(file) &&
        nearest(dirname(join(root, file))) === root
    );
};

/** Where toolchain root `root` of the checkout at `top` keeps its states files. */
const placeOf = async (
  top: string,
  root: string,
  nearest: (dir: string) => string | undefined
): Promise<StatesPlace> => {
  const tracked = await tracksOne(root, nearest);
  if (tracked === undefined) {
    return;
  }
  const given =
    tracked &&
    (await uiMocksHere(top).then(
      (here) =>
        here?.base !== null &&
        here?.folders.some(
          (folder) => join(top, folder) === join(root, UI_MOCKS_DIR)
        ),
      // Its git could not be read for them: what it tracks is known.
      () => false
    ));
  return tracked && !given ? "beside" : "folder";
};

/** One states file asked for: its toolchain root and its name from it, as it was asked. */
export interface AskedStates {
  file: string;
  root: string;
}

/**
 * Why states file `file` is refused as a canvas is made on it, in words that
 * name the right path: it stands at the place its root does not use, or at
 * both; undefined for one that may be drawn, or is not written. `kept`,
 * whether the hub has a repository for the tree: one with none may use
 * either place. Paths are said from `from`.
 */
export const misplacedStates = async (
  { file, root }: AskedStates,
  {
    from,
    kept,
    nearest,
    top,
  }: {
    from: string;
    kept: boolean;
    nearest: (dir: string) => string | undefined;
    top: string;
  }
): Promise<string | undefined> => {
  const other = otherStatesName(file);
  const [mock, beside] = isUiMock(file) ? [file, other] : [other, file];
  const [inFolder, besideIt] = [mock, beside].map((name) =>
    existsSync(join(root, name))
  );
  const said = (name: string): string => relative(from, join(root, name));
  if (!(inFolder || besideIt)) {
    return;
  }
  const place = await placeOf(top, root, nearest);
  const right = place === "beside" ? beside : mock;
  if (inFolder && besideIt) {
    return statesPlaceWords.twice(said(beside), said(mock), said(right));
  }
  if (!(kept && place)) {
    return;
  }
  const stands = inFolder ? mock : beside;
  return stands === right
    ? undefined
    : statesPlaceWords.misplaced(said(stands), said(right), place === "beside");
};

/** Where a states file asked for as `file`, and not written, goes; the name asked where either would do. */
export const statesGo = async (
  { file, root }: AskedStates,
  top: string,
  nearest: (dir: string) => string | undefined
): Promise<string> => {
  const place = await placeOf(top, root, nearest);
  if (!place || (place === "folder") === isUiMock(file)) {
    return file;
  }
  return place === "folder" ? uiMockOf(file) : otherStatesName(file);
};
