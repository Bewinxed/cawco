/**
 * The last time somebody asked this machine's agent to end: a restart or a
 * stop of its service, an update's among them. Kept on disk by whoever asks,
 * before it does (service-manager/install.ts), and by the agent as it hears
 * its signal, so it stands though the agent's loop is held and its service
 * manager kills it. An end after which nobody asked is the agent's own: a
 * crash, a kill for memory, the machine going down.
 */
import { statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeFolderSync } from "@cawco/core/folders";
import { cawcoDataDir } from "@cawco/core/paths/roots";

const path = (): string => join(cawcoDataDir(), "agent-end-asked");

/** The agent is asked to end, now. One that can't be written holds up no end: the next agent reads this one as its own. */
export const noteEndAsked = (): void => {
  try {
    makeFolderSync(cawcoDataDir());
    writeFileSync(path(), "");
  } catch (error) {
    console.warn(
      `[agent] ${path()} could not be written, so this end reads as the agent's own: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** When the agent was last asked to end (epoch ms); 0 when it never was. */
export const endAskedAt = (): number =>
  statSync(path(), { throwIfNoEntry: false })?.mtimeMs ?? 0;
