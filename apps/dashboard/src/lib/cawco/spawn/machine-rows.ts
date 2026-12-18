import { boardStore } from "../stores/board.svelte";

const HOME = /^\/(home|Users)\/[^/]+(?=\/|$)/u;

/** A machine's board row, by its id. */
export const machineOf = (id: string | null | undefined) =>
  boardStore.machines.find((row) => row.machineId === id);
/** A machine's name as a sentence says it. */
export const hostOf = (id: string): string => machineOf(id)?.hostname ?? id;
/** A path under a home folder as `~` says it, as the chips name a folder. */
export const tilde = (path: string): string => path.replace(HOME, "~");
