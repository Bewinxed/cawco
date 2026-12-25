/**
 * What names a tree's mock files in its repository (ui-mocks.ts): the ref
 * its folders last stood at, and the id a checkout no workspace is keeps its
 * own under. Apart from ui-mocks.ts, which a page loads too: this reads the
 * machine it runs on.
 */
import { createHash } from "node:crypto";
import { machineId } from "./machine-id";
import { placeIdOf } from "./workspace-id";

/** The refs of the trees of a repository, one each. */
export const UI_MOCKS_AT = "refs/cawco/ui-mocks/at/";

/** The ref that names what tree `id`'s folders last stood at. */
export const uiMocksAtRef = (id: string): string => `${UI_MOCKS_AT}${id}`;

/** The id the checkout at `top`, which is no workspace, keeps its snapshots under: its place on this machine. */
export const checkoutId = async (top: string): Promise<string> =>
  placeIdOf(
    createHash("sha256")
      .update(`ui-mocks\0${await machineId()}\0${top}`)
      .digest("hex")
  );
