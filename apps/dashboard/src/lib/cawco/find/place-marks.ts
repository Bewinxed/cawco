/**
 * The marks a finder row's project and machine wear, each the one it wears
 * where the app lists it: a project's folder in the rail's hue, a machine's
 * glyph in the machines list's, neutral while it is away. The places are
 * their host's to provide: the app's layout hands in the live ones
 * (place-marks-live.ts), and an artifact's own tab, which loads no store,
 * the machines its own socket tells it. Read as a row draws, so it follows
 * a machine as it comes and goes; a place no host holds is neutral.
 */
import { getContext, setContext } from "svelte";
import {
  machineHue,
  machineIcon,
} from "#lib/components/ui/machine-row/index.js";
import { markColour, markHue } from "../mark";
import type { PaneMachine } from "../preview/pane-fleet";

/** The fleet's places, as a host holds them. */
export interface Places {
  /** A project's folder, which its hue is read off; null where the host holds no such project. */
  folderOf: (projectId: string) => string | null;
  /** Every machine, in the machines list's order. */
  machines: () => readonly PaneMachine[];
}

const KEY = Symbol("places");

/** The places the finder rows under this component wear the marks of. */
export function providePlaces(places: Places): void {
  setContext(KEY, places);
}

const NONE: Places = { folderOf: () => null, machines: () => [] };

/** The places a host above provides; none where none does. */
export const placesHere = (): Places => getContext<Places>(KEY) ?? NONE;

export function projectMark(places: Places, id: string | undefined): string {
  const folder = id === undefined ? null : places.folderOf(id);
  return folder === null ? "currentColor" : markColour(markHue(folder));
}

export function machineMark(
  places: Places,
  id: string
): {
  hue: string;
  icon: ReturnType<typeof machineIcon>;
} {
  const machines = places.machines();
  const at = machines.findIndex((one) => one.machineId === id);
  const machine = machines[at];
  return {
    hue: machineHue(at, machine?.online ?? false),
    icon: machineIcon(machine?.os ?? ""),
  };
}
