import { boardStore } from "../stores/board.svelte";

const HOME = /^\/(home|Users)\/[^/]+(?=\/|$)/u;

/** A machine's board row, by its id. */
export const machineOf = (id: string | null | undefined) =>
  boardStore.machines.find((row) => row.machineId === id);
/** A machine's name as a sentence says it. */
export const hostOf = (id: string): string => machineOf(id)?.hostname ?? id;
/** A path under a home folder as `~` says it, as the chips name a folder. */
export const tilde = (path: string): string => path.replace(HOME, "~");

/**
 * A machine row's corners in the machines popover (MachinesChip): a chosen
 * row beside a chosen neighbour squares the corners they share, so a run of
 * chosen machines reads as one block; every other corner is the row's own,
 * `glide-row-r`, concentric with the popover's surface (The Concentric Rule).
 * `border-radius` shorthand: top-left top-right bottom-right bottom-left.
 */
export function machineRowRadius(
  on: boolean,
  prev: boolean,
  next: boolean
): string {
  const r = "var(--radius-xs)";
  return `${on && prev ? "0 0" : `${r} ${r}`} ${on && next ? "0 0" : `${r} ${r}`}`;
}
